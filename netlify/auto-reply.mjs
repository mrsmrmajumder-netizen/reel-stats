// Public replies under comments on the announcement reel, through the official Instagram API.
// Safety: starts OFF, one reply per run, at least a minute apart, once per person, and it
// stops by itself on any error. Nothing here sends a DM.
//
// Saved in two places, so the timer can never turn the switch back on:
//   reply-on   { on }                         written only by the owner's switch
//   reply-log  { log, lastAt, checkedAt, ... } written with a check for other runs

import { randomUUID } from "node:crypto";
import { env, UserError, graphGet, metaIds } from "./functions/stats.mjs";
import { cleanUser, replyPlan, replyText, REPLY_TEXT, spinOpen } from "./contest-core.mjs";
import { change, loadState, now, read, readComments, write } from "./contest-data.mjs";

const GAP_MS = 60e3;         // never closer together than this (the timer itself runs every 2 minutes)
const LOOK_AGAIN_MS = 9.5 * 60e3; // with nobody waiting, look for new comments about every 10 minutes
const LOST_MS = 90e3;        // a reply still "sending" after this long was never confirmed
const EMPTY = { log: [], lastAt: 0, checkedAt: 0, waiting: 0, halt: null };
const KEY = "reply-log";

const PERMISSION = "Instagram does not allow the app to reply yet. Make a new Meta token with the instagram_manage_comments permission, put it in Netlify as META_PAGE_TOKEN, then deploy again.";
const UNCLEAR = "It is not clear whether the reply was posted. Check that comment on Instagram before turning this on again.";

const halt = (message) => change(KEY, EMPTY, (r) => { r.halt = { message, at: new Date(now()).toISOString() }; });

export async function switchReplies(on) {
  if (on) {
    const r = { ...EMPTY, ...(await read(KEY)) };
    if (!r.log.some((l) => l.status === "sent")) throw new UserError("Send 1 test reply first and check it on Instagram.");
    await change(KEY, EMPTY, (x) => { x.halt = null; x.checkedAt = 0; });
  }
  await write("reply-on", { on });
}

// What the contest page shows.
export async function replyInfo(data, state, announcement) {
  const [sw, saved] = await Promise.all([read("reply-on"), read(KEY)]);
  const r = { ...EMPTY, ...saved }, post = data.posts.find((p) => p.id === announcement) || null;
  const plan = post ? replyPlan(post, state, r.log, data.me) : null;
  return { on: Boolean(sw?.on) && !r.halt, halt: r.halt, log: r.log.slice().reverse(), text: REPLY_TEXT,
    tested: r.log.some((l) => l.status === "sent"), queue: plan?.queue || [], manual: plan?.manual || [] };
}

// Posts one reply. Instagram's answer decides what happens next.
async function post(comment, message, token) {
  let res, body;
  try {
    res = await fetch(`https://graph.facebook.com/${env("GRAPH_VERSION") || "v27.0"}/${comment}/replies`, {
      method: "POST", body: new URLSearchParams({ message, access_token: token }), signal: AbortSignal.timeout(12e3) });
    body = await res.json();
  } catch { return { status: "unclear", error: UNCLEAR }; }
  if (res.ok && body.id) return { status: "sent", reply: body.id };
  const e = body.error;
  if (!e || e.code === 1 || e.code === 2) return { status: "unclear", error: UNCLEAR };
  if (e.code === 10 || (e.code >= 200 && e.code <= 299)) return { status: "retry", error: PERMISSION };
  if (e.code === 190) return { status: "retry", error: "The Meta token has expired. Put a new META_PAGE_TOKEN in Netlify, then deploy again." };
  if ([4, 17, 32, 368, 613].includes(e.code)) return { status: "retry", error: "Instagram has limited replies for now. Wait a few hours before turning this on again. (" + e.message + ")" };
  return { status: "failed", error: e.message || "Instagram error " + e.code };
}

// Sends at most one reply. only = a comment id: the owner's test. Otherwise the timer.
export async function sendReply({ only } = {}) {
  if (!only && !(await read("reply-on"))?.on) return "off";
  const r = { ...EMPTY, ...(await read(KEY)) }, t = now();
  // A test by hand after a stop must not start the timer again by itself.
  if (only && r.halt) await write("reply-on", { on: false });
  if (!only && r.halt) return "stopped";
  if (spinOpen(t)) { if (only) throw new UserError("The contest has closed."); return "closed"; }
  if (t - r.lastAt < GAP_MS) { if (only) throw new UserError("Wait a minute between replies."); return "too soon"; }
  if (!only && r.log.some((l) => l.status === "sending" && t - Date.parse(l.at) > LOST_MS)) {
    await change(KEY, EMPTY, (x) => { for (const l of x.log) if (l.status === "sending") Object.assign(l, { status: "unclear", error: UNCLEAR }); });
    await halt(UNCLEAR);
    return "stopped";
  }
  if (!only && !r.waiting && t - r.checkedAt < LOOK_AGAIN_MS) return "nothing new";

  const began = Date.now(), token = env("META_PAGE_TOKEN"), state = await loadState();
  let plan, me;
  try {
    if (!token) throw new UserError("Instagram is not connected (META_PAGE_TOKEN is missing).");
    if (!state.announcement) throw new UserError("Choose the announcement reel first.");
    const [{ ig }, comments, info] = await Promise.all([metaIds(token), readComments(state.announcement, token),
      graphGet("/" + state.announcement, { fields: "timestamp" }, token, "Instagram")]);
    me = ig?.username;
    if (!me) throw new UserError("No Instagram account is linked to this Page.");
    const others = comments.filter((c) => cleanUser(c.user) !== cleanUser(me));
    if (others.length && !others.some((c) => c.user)) throw new UserError(PERMISSION);
    plan = replyPlan({ id: state.announcement, publishedAt: info.timestamp, comments }, state, r.log, me);
  } catch (e) {
    if (only) throw e;
    await halt(e.message);
    return "stopped";
  }
  const next = only ? plan.queue.find((q) => q.comment === only) : plan.queue[0];
  if (!next) {
    if (only) throw new UserError("That comment no longer needs a reply. Refresh the page.");
    await change(KEY, EMPTY, (x) => { x.checkedAt = t; x.waiting = 0; });
    return "nobody waiting";
  }

  // Netlify ends a timer run after 30 seconds. If loading was slow, leave the reply to the next run.
  if (!only && Date.now() - began > 14e3) return "loading was slow";

  // Take the turn first. If another run got here before us, this one sends nothing.
  const message = replyText(next.user), run = randomUUID();
  const mine = await change(KEY, EMPTY, (x) => {
    if (t - x.lastAt < GAP_MS || x.log.some((l) => l.user === next.user && !["retry", "failed"].includes(l.status))) return false;
    x.log.push({ run, user: next.user, comment: next.comment, text: next.text.slice(0, 300), message, status: "sending", at: new Date(t).toISOString(), test: Boolean(only) });
    Object.assign(x, { lastAt: t, checkedAt: t, waiting: plan.queue.length - 1 });
  });
  if (!mine) { if (only) throw new UserError("Another reply is being sent. Wait a minute."); return "another run"; }
  // Storage can say "saved" when it was not. Send only if the log really has this turn.
  if (!(await read(KEY))?.log?.some((l) => l.run === run)) throw new UserError("The log could not be saved, so nothing was sent. Try again.");
  // The switch may have been turned off while the comments were loading.
  const off = !only && !(await read("reply-on"))?.on;
  const result = off ? { status: "retry", error: "Turned off before it was sent" } : await post(next.comment, message, token);
  await change(KEY, EMPTY, (x) => {
    Object.assign(x.log.find((l) => l.run === run) || {}, result);
    if (off) return;
    x.halt = result.status === "sent" ? null : { message: `@${next.user}: ${result.error}`, at: new Date(now()).toISOString() };
  });
  if (only && result.status !== "sent") throw new UserError(result.error);
  return result.status;
}
