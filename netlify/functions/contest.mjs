// Instagram comments + contest entries. Private: needs CONTEST_PIN.
//   GET  /api/contest            everything the contest page shows   (x-contest-pin header)
//   POST /api/contest            save a question / decision / follower list
//   GET  /claude/contest?key=..  read-only text report for Claude    (key made from the PIN)

import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { env, UserError, graphGet, metaIds } from "./stats.mjs";
import { DEFAULTS, buildContest, cleanUser, contestReport, emptyState, followStatus, isContestReel } from "../contest-core.mjs";

const MIN_PIN = 8;
const same = (a, b) => {
  const h = (x) => createHmac("sha256", "cmp").update(String(x)).digest();
  return timingSafeEqual(h(a), h(b));
};
const readKey = (pin) => createHmac("sha256", pin).update("contest-read-only").digest("hex").slice(0, 32);

// ---------- saved data (Netlify Blobs; a local file when testing) ----------
const localFile = () => process.env.CONTEST_LOCAL_FILE;
async function blobStore() {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "contest", consistency: "strong" });
}
async function loadState() {
  let s = null;
  if (localFile()) s = await readFile(localFile(), "utf8").then(JSON.parse, () => null);
  else s = await (await blobStore()).get("state", { type: "json" });
  return { ...emptyState(), ...(s || {}) };
}
async function saveState(s) {
  if (localFile()) return writeFile(localFile(), JSON.stringify(s));
  await (await blobStore()).setJSON("state", s);
}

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
async function fetchPosts(token) {
  const { ig } = await metaIds(token);
  if (!ig) throw new UserError("No Instagram account is linked to this Page.");
  const media = await allPages(`/${ig.id}/media`,
    { fields: "id,caption,permalink,thumbnail_url,media_url,media_type,timestamp,comments_count", limit: "100" }, token, "Instagram", 10);
  const posts = await pool(media, 8, async (m) => {
    const raw = m.comments_count
      ? await allPages(`/${m.id}/comments`, { fields: `${FIELDS},replies.limit(50){${FIELDS}}`, limit: "50" }, token, "Instagram comments", 200)
      : [];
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
    return {
      id: m.id, title: (m.caption || "").split("\n")[0].slice(0, 140) || "Instagram post", publishedAt: m.timestamp,
      url: m.permalink, thumb: m.thumbnail_url || (m.media_type === "IMAGE" ? m.media_url : null) || null, comments,
    };
  });
  return { me: ig.username, followersCount: ig.followers_count ?? null, posts, updatedAt: new Date().toISOString() };
}

let cache = null; // reused for 60s while the function stays warm
async function getPosts(fresh) {
  const token = env("META_PAGE_TOKEN");
  if (!token) throw new UserError("Instagram is not connected (META_PAGE_TOKEN is missing).");
  if (!fresh && cache && Date.now() - cache.at < 60e3) return cache.data;
  const data = await fetchPosts(token);
  cache = { at: Date.now(), data };
  return data;
}

const namesMissing = (d) => {
  const all = d.posts.flatMap((p) => p.comments);
  return all.length > 0 && !all.some((c) => c.user);
};

// ---------- changes from the contest page ----------
const text = (v, max) => String(v ?? "").trim().slice(0, max);
function applyChange(s, b) {
  const user = cleanUser(b.user);
  const id = /^\d+$/.test(b.reel || "") ? b.reel : null;
  if (b.op === "reel" && id) {
    const r = (s.reels[id] ||= {});
    if ("question" in b) r.question = text(b.question, 300);
    if ("answers" in b) r.answers = text(b.answers, 300);
    if ("include" in b) r.include = Boolean(b.include);
  } else if (b.op === "verdict" && id && user) {
    const k = id + ":" + user;
    if (b.value === "correct" || b.value === "wrong") s.verdicts[k] = b.value; else delete s.verdicts[k];
  } else if (b.op === "follow" && user) {
    if (typeof b.value === "boolean") s.follow[user] = b.value; else delete s.follow[user];
  } else if (b.op === "out" && user) {
    if (b.value) s.out[user] = true; else delete s.out[user];
  } else if (b.op === "followers" && Array.isArray(b.list)) {
    const list = {};
    for (const [u, t] of b.list.slice(0, 200000)) {
      const name = cleanUser(u);
      if (/^[a-z0-9._]{1,30}$/.test(name)) list[name] = Number(t) || 0;
    }
    if (!Object.keys(list).length) throw new UserError("No followers found in that file.");
    const old = s.followers?.list;
    s.followers = { importedAt: new Date().toISOString(), list, left: old ? Object.keys(old).filter((u) => !(u in list)).slice(0, 500) : [] };
  } else throw new UserError("Unknown change.");
  return s;
}

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

export default async (req) => {
  const url = new URL(req.url);
  const pin = env("CONTEST_PIN") || "";
  const report = url.pathname.startsWith("/claude");
  const plain = (body, status) => new Response(body, { status, headers: {
    "content-type": "text/markdown; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
  try {
    if (pin.length < MIN_PIN) {
      const msg = `Set a password first: add CONTEST_PIN (at least ${MIN_PIN} characters) in Netlify, then redeploy.`;
      return report ? plain(`# Contest report not ready\n\n${msg}\n`, 503) : json({ error: msg, setup: true }, 503);
    }
    if (report) {
      if (!same(url.searchParams.get("key") || "", readKey(pin)))
        return plain("# Private report\n\nThis link needs its key. Ask the creator for the link from the Contest page (\"Copy link for Claude\").\n", 401);
      const [data, state] = await Promise.all([getPosts(true), loadState()]);
      const f = state.followers;
      return plain(contestReport({ ...data, namesMissing: namesMissing(data),
        followers: f && { count: Object.keys(f.list).length, importedAt: f.importedAt } }, buildContest(data.posts, state, data.me)), 200);
    }
    if (!same(req.headers.get("x-contest-pin") || "", pin)) {
      await new Promise((r) => setTimeout(r, 600)); // slows down guessing
      return json({ error: "Wrong password.", auth: true }, 401);
    }
    if (req.method === "POST") {
      await saveState(applyChange(await loadState(), await req.json()));
      return json({ ok: true });
    }
    const [data, state] = await Promise.all([getPosts(url.searchParams.has("fresh")), loadState()]);
    const f = state.followers;
    const commenters = new Set(data.posts.flatMap((p) => p.comments.map((c) => cleanUser(c.user))).filter(Boolean));
    return json({
      me: data.me, updatedAt: data.updatedAt, followersCount: data.followersCount, namesMissing: namesMissing(data), rules: DEFAULTS,
      claudePath: "/claude/contest?key=" + readKey(pin),
      posts: data.posts.map((p) => ({ ...p, contest: isContestReel(p, state) })),
      ...buildContest(data.posts, state, data.me),
      follows: Object.fromEntries([...commenters].map((u) => [u, followStatus(u, state)])),
      followers: f && { importedAt: f.importedAt, left: f.left, list: Object.entries(f.list).sort((a, b) => b[1] - a[1]) },
    });
  } catch (e) {
    const msg = e instanceof UserError ? e.message : "Something went wrong: " + e.message;
    return report ? plain(`# Contest report unavailable\n\n${msg}\n`, 502) : json({ error: msg }, 502);
  }
};

export const config = { path: ["/api/contest", "/claude/contest"] };
