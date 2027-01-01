// Instagram comments + contest entries. Private: needs CONTEST_PIN.
//   GET  /api/contest            everything the contest page shows   (x-contest-pin header)
//   POST /api/contest            save one change, or make the final spin; answers with the new page data
//   GET  /claude/contest?key=..  read-only text report for Claude    (key made from the PIN)

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { env, UserError } from "./stats.mjs";
import { RULES, buildContest, cleanUser, contestReport, finalSlices, followStatus, spinOpen, wheelSlices } from "../contest-core.mjs";
import { getPosts, loadState, now, saveState } from "../contest-data.mjs";
import { replyInfo, sendReply, switchReplies } from "../auto-reply.mjs";

const MIN_PIN = 8;
const same = (a, b) => {
  const h = (x) => createHmac("sha256", "cmp").update(String(x)).digest();
  return timingSafeEqual(h(a), h(b));
};
const readKey = (pin) => createHmac("sha256", pin).update("contest-read-only").digest("hex").slice(0, 32);

const namesMissing = (d) => {
  const all = d.posts.flatMap((p) => p.comments);
  return all.length > 0 && !all.some((c) => c.user);
};

// ---------- changes from the contest page ----------
const text = (v, max) => String(v ?? "").trim().slice(0, max);
const setMark = (map, key, value, allowed) => { if (allowed.includes(value)) map[key] = value; else delete map[key]; };
function applyChange(s, b) {
  const user = cleanUser(b.user), named = /^[a-z0-9._]{1,30}$/.test(user);
  const n = Number.isInteger(b.n) && b.n >= 1 && b.n <= RULES.questions ? b.n : 0;
  const reel = /^\d+$/.test(b.reel || "") ? b.reel : null;
  if (b.op === "started") s.started = b.value === true;
  else if (b.op === "announcement" && reel) {
    if (Object.values(s.questions).some((q) => q.reel === reel)) throw new UserError("That reel is already a question reel.");
    s.announcement = reel;
  } else if (b.op === "question" && n) {
    if (reel) {
      const used = Object.keys(s.questions).find((k) => s.questions[k].reel === reel && Number(k) !== n);
      if (used) throw new UserError(`That reel is already question ${used}.`);
      if (reel === b.announcement || reel === s.announcement) throw new UserError("That is the announcement reel.");
    }
    s.questions[n] = { reel, day: Number.isInteger(b.day) && b.day >= 1 && b.day <= 30 ? b.day : null, question: text(b.question, 300), answers: text(b.answers, 300) };
  } else if (b.op === "mark" && n && named) setMark(s.marks, n + ":" + user, b.value, ["correct", "wrong"]);
  else if (b.op === "follow" && named) setMark(s.follow, user, b.value, [true, false]);
  else if (b.op === "like" && named) setMark(s.like, user, b.value, [true, false]);
  else if (b.op === "out" && named) setMark(s.out, user, b.value, [true]);
  else if (b.op === "mentions" && named) {
    const p = (s.people[user] ||= {});
    if (Number.isInteger(b.value) && b.value >= 0 && b.value <= 1000) p.mentions = b.value; else delete p.mentions;
  } else if (b.op === "add") {
    if (!named) throw new UserError("That is not an Instagram username.");
    const p = (s.people[user] ||= {});
    p.added = true;
    if (Number.isInteger(b.value) && b.value >= 0 && b.value <= 1000) p.mentions = b.value;
  } else if (b.op === "unadd" && named) delete s.people[user];
  else if (b.op === "clearWinners") s.winners = [];
  else if (b.op === "followers" && Array.isArray(b.list)) {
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

// One final spin. The winner is picked and saved here, so a reload or a second phone cannot change it.
function finalSpin(s, data, b) {
  if (!spinOpen(now())) throw new UserError("The final spin opens on 31 January.");
  if (s.winners.length >= RULES.winners) throw new UserError("All 10 winners are already picked.");
  if (b.n !== s.winners.length) throw new UserError("The winner list has changed. Refresh and try again.");
  const slices = finalSlices(buildContest(data.posts, s, data.me).entries, s.winners);
  if (!slices.length) throw new UserError("No ACTIVE people are left to spin for.");
  let x = randomInt(slices.reduce((a, e) => a + e.space, 0)); // chance = space / total
  const index = slices.findIndex((e) => (x -= e.space) < 0);
  s.winners.push({ user: slices[index].name, space: slices[index].space, at: new Date().toISOString() });
  return { slices, index };
}

async function pageData(data, state, pin) {
  const f = state.followers, contest = buildContest(data.posts, state, data.me);
  const commenters = new Set(data.posts.flatMap((p) => p.comments.map((c) => cleanUser(c.user))).filter(Boolean));
  return {
    ...data, ...contest, rules: RULES, namesMissing: namesMissing(data), claudePath: "/claude/contest?key=" + readKey(pin),
    reply: await replyInfo(data, state, contest.announcement),
    started: state.started, winners: state.winners, spinOpen: spinOpen(now()),
    wheel: wheelSlices(contest.entries), practice: wheelSlices(contest.entries, true), final: finalSlices(contest.entries, state.winners),
    follows: Object.fromEntries([...commenters].map((u) => [u, followStatus(u, state)])),
    followers: f && { importedAt: f.importedAt, left: f.left, list: Object.entries(f.list).sort((a, b) => b[1] - a[1]) },
  };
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
        followers: f && { count: Object.keys(f.list).length, importedAt: f.importedAt } }, buildContest(data.posts, state, data.me), state), 200);
    }
    if (!same(req.headers.get("x-contest-pin") || "", pin)) {
      await new Promise((r) => setTimeout(r, 600)); // slows down guessing
      return json({ error: "Wrong password.", auth: true }, 401);
    }
    if (req.method === "POST") {
      const b = await req.json();
      const [data, state] = await Promise.all([getPosts(false), loadState()]);
      if (b.op === "replySwitch" || b.op === "replyTest") {
        // The reel the owner saw on the screen is the one that gets the replies.
        if (!state.announcement) {
          state.announcement = buildContest(data.posts, state, data.me).announcement;
          if (state.announcement) await saveState(state);
        }
        if (b.op === "replySwitch") await switchReplies(b.value === true);
        else await sendReply({ only: String(b.comment || "") });
        return json(await pageData(await getPosts(b.op === "replyTest"), state, pin));
      }
      const spin = b.op === "spin" ? finalSpin(state, data, b) : void applyChange(state, b);
      await saveState(state);
      return json({ ...(await pageData(data, state, pin)), ...(spin && { spin }) });
    }
    const [data, state] = await Promise.all([getPosts(url.searchParams.has("fresh")), loadState()]);
    return json(await pageData(data, state, pin));
  } catch (e) {
    const msg = e instanceof UserError ? e.message : "Something went wrong: " + e.message;
    return report ? plain(`# Contest report unavailable\n\n${msg}\n`, 502) : json({ error: msg }, 502);
  }
};

export const config = { path: ["/api/contest", "/claude/contest"] };
