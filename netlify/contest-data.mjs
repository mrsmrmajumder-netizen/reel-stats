// Saved contest data and reading Instagram. Shared by the contest page and the automatic replies.

import { readFileSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { env, UserError, graphGet, metaIds } from "./functions/stats.mjs";
import { RULES, emptyState } from "./contest-core.mjs";

// ---------- saved data (Netlify Blobs; a local file when testing) ----------
const localFile = () => process.env.CONTEST_LOCAL_FILE;
async function blobStore() {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "contest", consistency: "strong" });
}
export async function read(key) {
  if (localFile()) return readFile(localFile() + (key === "state" ? "" : "." + key), "utf8").then(JSON.parse, () => null);
  return (await blobStore()).get(key, { type: "json" });
}
export async function write(key, v) {
  if (localFile()) return writeFile(localFile() + (key === "state" ? "" : "." + key), JSON.stringify(v));
  await (await blobStore()).setJSON(key, v);
}
export const loadState = async () => ({ ...emptyState(), ...((await read("state")) || {}) });
export const saveState = (s) => write("state", s);
// Changes one saved item safely when two runs happen at the same moment: the slower
// one sees that the item moved on and starts again. fn returns false to change nothing.
export async function change(key, empty, fn) {
  for (let i = 0; i < 6; i++) {
    if (localFile()) {
      const path = localFile() + "." + key, get = () => { try { return readFileSync(path, "utf8"); } catch { return null; } };
      const was = get(), v = was ? JSON.parse(was) : structuredClone(empty);
      if ((await fn(v)) === false) return null;
      if (get() === was) { writeFileSync(path, JSON.stringify(v)); return v; }
    } else {
      const store = await blobStore(), got = await store.getWithMetadata(key, { type: "json" });
      const v = got?.data || structuredClone(empty);
      if ((await fn(v)) === false) return null;
      const r = await store.setJSON(key, v, got ? { onlyIfMatch: got.etag } : { onlyIfNew: true });
      if (r.modified) return v;
    }
  }
  throw new Error("Could not save. Try again.");
}
// The clock can only be moved in a local test.
export const now = () => (localFile() && process.env.CONTEST_NOW ? Date.parse(process.env.CONTEST_NOW) : Date.now());

// ---------- Instagram ----------
async function allPages(path, params, token, label, maxPages) {
  const out = [];
  let data = await graphGet(path, params, token, label);
  for (let i = 1; ; i++) {
    out.push(...(data.data || []));
    if (!data.paging?.next) return out;
    // Never quietly drop entries: a contest must count everyone.
    if (i >= maxPages) throw new UserError(`${label}: too many to load in one go.`);
    data = await graphGet(data.paging.next, {}, token, label);
  }
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

const FIELDS = "id,text,username,from{username},timestamp";
// Every comment on one reel. replyTo is null for a top-level comment.
export async function readComments(id, token) {
  const raw = await allPages(`/${id}/comments`, { fields: `${FIELDS},replies.limit(50){${FIELDS}}`, limit: "50" }, token, "Instagram comments", 200);
  const comments = [];
  for (const c of raw) {
    const one = (x, replyTo) => comments.push({ id: x.id, user: x.username || x.from?.username || null, text: x.text || "", at: x.timestamp, replyTo });
    one(c, null);
    let r = c.replies;
    while (r) {
      for (const x of r.data || []) one(x, c.id);
      r = r.paging?.next ? await graphGet(r.paging.next, {}, token, "Instagram replies") : null;
    }
  }
  return comments;
}
async function fetchPosts(token) {
  const { ig } = await metaIds(token);
  if (!ig) throw new UserError("No Instagram account is linked to this Page.");
  const media = await allPages(`/${ig.id}/media`,
    { fields: "id,caption,permalink,thumbnail_url,media_url,media_type,timestamp,comments_count", limit: "100" }, token, "Instagram", 10);
  const posts = await pool(media, 8, async (m) => {
    const comments = m.comments_count ? await readComments(m.id, token) : [];
    return {
      id: m.id, title: (m.caption || "").split("\n")[0].slice(0, 140) || "Instagram post", publishedAt: m.timestamp,
      url: m.permalink, thumb: m.thumbnail_url || (m.media_type === "IMAGE" ? m.media_url : null) || null, comments,
    };
  });
  return { me: ig.username, followersCount: ig.followers_count ?? null, posts, updatedAt: new Date().toISOString() };
}

let cache = null; // reused for 60s while the function stays warm
export async function getPosts(fresh) {
  const token = env("META_PAGE_TOKEN");
  if (!token) throw new UserError("Instagram is not connected (META_PAGE_TOKEN is missing).");
  if (!fresh && cache && Date.now() - cache.at < 60e3) return cache.data;
  let data;
  try { data = await fetchPosts(token); }
  catch (e) { // Instagram is down: use the last good copy, so the live spin is never stuck
    const old = await read("posts");
    if (!old) throw e;
    return { ...old, stale: true, problem: e.message };
  }
  cache = { at: Date.now(), data };
  const keep = write("posts", { ...data, posts: data.posts.filter((p) => Date.parse(p.publishedAt) >= Date.parse(RULES.start + "T00:00:00+06:00")) });
  await keep.catch((e) => console.error("saved copy failed:", e.message));
  return data;
}
