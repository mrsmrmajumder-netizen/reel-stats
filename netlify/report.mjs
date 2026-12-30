// Builds the plain-text (Markdown) report served at /claude.
// It is written for an AI assistant: every number it needs, what each number
// means, and what the creator wants from the analysis.

const TZ = "Asia/Dhaka";
const fmtNum = (v) => (v == null ? "–" : Number(v).toLocaleString("en-US"));
const fmtS = (v) => (v == null ? "–" : `${Number(v).toFixed(1)}s`);
const pct = (v) => (v == null || !Number.isFinite(v) ? "–" : `${(v * 100).toFixed(1)}%`);
const div = (a, b) => (a == null || !b ? null : a / b);
const avg = (xs) => { const v = xs.filter((x) => x != null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const sum = (xs) => xs.reduce((a, x) => a + (x || 0), 0);
const clean = (s) => String(s || "").replace(/\|/g, "/").replace(/\s+/g, " ").trim();

function when(iso, withYear = false) {
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: TZ, day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}),
    hour: "numeric", minute: "2-digit", hour12: true,
  });
}
const slotOf = (iso) => new Date(iso).toLocaleString("en-GB", { timeZone: TZ, hour: "numeric", hour12: true });

// FB retention graph -> "0s 100% · 3s 47% · ..."
function retentionLine(ret, length) {
  if (!ret) return null;
  const keys = Object.keys(ret).map(Number).sort((a, b) => a - b);
  if (!keys.length) return null;
  const last = keys[keys.length - 1];
  const marks = [0, 1, 2, 3, 5, 10, 15, 20, 30, 45, 60].filter((s) => s < last);
  marks.push(last);
  const at = (s) => { const k = keys.filter((x) => x <= s).pop(); return k == null ? null : ret[k]; };
  return [...new Set(marks)].map((s) => `${s}s ${Math.round((at(s) ?? 0) * 100)}%`).join(" · ");
}
const holdAt = (ret, s) => {
  if (!ret) return null;
  const keys = Object.keys(ret).map(Number).sort((a, b) => a - b).filter((k) => k <= s);
  return keys.length ? ret[keys[keys.length - 1]] : null;
};
// Second where FB retention first drops by >= 25 points in one step: the biggest "swipe away" moment.
function biggestDrop(ret) {
  if (!ret) return null;
  const keys = Object.keys(ret).map(Number).sort((a, b) => a - b);
  let best = null;
  for (let i = 1; i < keys.length; i++) {
    const d = ret[keys[i - 1]] - ret[keys[i]];
    if (!best || d > best.d) best = { s: keys[i], d };
  }
  return best && best.d > 0 ? best : null;
}

const igEng = (ig) => ig && div(sum([ig.likes, ig.comments, ig.shares, ig.saves]), ig.views);
const ytEng = (yt) => yt && div(sum([yt.likes, yt.comments]), yt.views);
const fbEng = (fb) => fb && div(sum([fb.likes, fb.comments]), fb.views);
const totalViews = (r) => sum([r.yt?.views, r.ig?.views, r.fb?.views]);

export function buildReport(d) {
  const reels = [...d.reels].sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt));
  reels.forEach((r, i) => (r.n = i + 1));
  const newest = [...reels].reverse();
  const L = [];
  const p = (s = "") => L.push(s);
  const first = reels[0]?.publishedAt, last = reels[reels.length - 1]?.publishedAt;
  const channel = d.channel?.title || "PMRisHERE";

  p(`# ${channel}: reel performance report (YouTube Shorts · Instagram Reels · Facebook Reels)`);
  p();
  p(`Generated ${when(d.updatedAt, true)} (Bangladesh time, UTC+6). Live data: this page is rebuilt from the platform APIs every time it is opened.`);
  if (first) p(`Covers ${reels.length} reels posted from ${when(first, true)} to ${when(last, true)}.`);
  p();

  p(`## For the AI reading this`);
  p(`- The creator posts the **same reel on all three platforms** at the same time (usually 1:00 PM and 8:00 PM Bangladesh time). Each row below is one reel with its stats on each platform. Titles and captions differ per platform; the video is the same. Reels were matched by go-live time and video length.`);
  p(`- Use this data to explain what is working and what is not, and to guide the **next scripts**: hooks, topics, angles, length, pacing, titles/captions, posting time, and platform differences. Be specific and cite reel numbers (#) and numbers from the tables.`);
  p(`- Channel niche: Marvel / MCU explainers in Bangla ("Road to Doomsday" series = build-up to Avengers: Doomsday).`);
  p(`- **Metric notes**`);
  p(`  - YouTube views are the *public* count, which lags YouTube Studio by up to 1–2 days for new uploads. YouTube watch time and retention are not available here.`);
  p(`  - Instagram "views" = plays; "reach" = unique accounts; "avg watch" = average seconds watched per play.`);
  p(`  - Facebook "plays" includes replays; "avg watch" = average seconds watched; "retention" = share of viewers still watching at each second (Facebook's own graph). "5s hold" = retention at 5 seconds, the best hook-strength signal here (Facebook counts the first 3 seconds as 100% for every reel, so 3s tells nothing).`);
  p(`  - "Watch %" = avg watch ÷ video length. Engagement = (likes + comments + shares + saves) ÷ views.`);
  p(`  - Very new reels (under ~24 h) are still growing; compare them with care.`);
  p();

  // ---- accounts
  const yt = reels.map((r) => r.yt).filter(Boolean), ig = reels.map((r) => r.ig).filter(Boolean), fb = reels.map((r) => r.fb).filter(Boolean);
  p(`## Accounts`);
  p(`| Platform | Followers | Reels here | Total views | Avg views / reel | Avg engagement | Avg watch % |`);
  p(`|---|---|---|---|---|---|---|`);
  const watchPct = (list, key = "avgWatchS") => avg(reels.filter((r) => list(r)?.[key] != null && r.seconds).map((r) => list(r)[key] / r.seconds));
  p(`| YouTube | ${fmtNum(d.channel?.subscribers)} subscribers | ${yt.length} | ${fmtNum(sum(yt.map((x) => x.views)))} | ${fmtNum(Math.round(avg(yt.map((x) => x.views)) || 0))} | ${pct(avg(yt.map(ytEng)))} | – |`);
  p(`| Instagram${d.meta?.ig ? ` (@${d.meta.ig})` : ""} | ${fmtNum(d.meta?.igFollowers)} | ${ig.length} | ${fmtNum(sum(ig.map((x) => x.views)))} | ${fmtNum(Math.round(avg(ig.map((x) => x.views)) || 0))} | ${pct(avg(ig.map(igEng)))} | ${pct(watchPct((r) => r.ig))} |`);
  p(`| Facebook${d.meta?.page ? ` (${d.meta.page})` : ""} | ${fmtNum(d.meta?.pageFollowers)} | ${fb.length} | ${fmtNum(sum(fb.map((x) => x.views)))} | ${fmtNum(Math.round(avg(fb.map((x) => x.views)) || 0))} | ${pct(avg(fb.map(fbEng)))} | ${pct(watchPct((r) => r.fb))} |`);
  p();

  // ---- all reels table
  p(`## All reels (newest first)`);
  p(`| # | Posted (BD) | Len | Total views | YT views | YT likes | YT cmts | IG views | IG reach | IG likes | IG shares | IG saves | IG avg watch | FB plays | FB likes | FB avg watch | FB 5s hold | Title (YouTube) |`);
  p(`|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const r of newest) {
    p(`| ${r.n} | ${when(r.publishedAt)} | ${r.seconds ? r.seconds + "s" : "–"} | ${fmtNum(totalViews(r))} | ${fmtNum(r.yt?.views)} | ${fmtNum(r.yt?.likes)} | ${fmtNum(r.yt?.comments)} | ${fmtNum(r.ig?.views)} | ${fmtNum(r.ig?.reach)} | ${fmtNum(r.ig?.likes)} | ${fmtNum(r.ig?.shares)} | ${fmtNum(r.ig?.saves)} | ${fmtS(r.ig?.avgWatchS)} | ${fmtNum(r.fb?.views)} | ${fmtNum(r.fb?.likes)} | ${fmtS(r.fb?.avgWatchS)} | ${pct(holdAt(r.fb?.retention, 5))} | ${clean(r.yt?.title || r.title).slice(0, 70)} |`);
  }
  p();

  // ---- pre-computed patterns
  p(`## Patterns (pre-computed)`);
  const top = (fn, k = 3) => [...reels].filter((r) => fn(r) != null).sort((a, b) => fn(b) - fn(a)).slice(0, k);
  const name = (r) => `#${r.n} "${clean(r.yt?.title || r.title).slice(0, 45)}"`;
  p(`- Top by total views: ${top(totalViews).map((r) => `${name(r)} (${fmtNum(totalViews(r))})`).join("; ")}`);
  p(`- Top on YouTube: ${top((r) => r.yt?.views).map((r) => `${name(r)} (${fmtNum(r.yt.views)})`).join("; ")}`);
  p(`- Top on Instagram: ${top((r) => r.ig?.views).map((r) => `${name(r)} (${fmtNum(r.ig.views)})`).join("; ")}`);
  p(`- Top on Facebook: ${top((r) => r.fb?.views).map((r) => `${name(r)} (${fmtNum(r.fb.views)})`).join("; ")}`);
  p(`- Lowest total views: ${[...reels].sort((a, b) => totalViews(a) - totalViews(b)).slice(0, 3).map((r) => `${name(r)} (${fmtNum(totalViews(r))})`).join("; ")}`);
  const slots = {};
  for (const r of reels) (slots[slotOf(r.publishedAt)] ||= []).push(r);
  p(`- By posting time (BD): ${Object.entries(slots).map(([s, rs]) => `${s}: ${rs.length} reels, avg total views ${fmtNum(Math.round(avg(rs.map(totalViews))))}`).join(" | ")}`);
  const buckets = [["under 35s", (s) => s < 35], ["35–45s", (s) => s >= 35 && s <= 45], ["over 45s", (s) => s > 45]];
  p(`- By length: ${buckets.map(([lbl, f]) => { const rs = reels.filter((r) => r.seconds && f(r.seconds)); return `${lbl}: ${rs.length} reels, avg total views ${rs.length ? fmtNum(Math.round(avg(rs.map(totalViews)))) : "–"}`; }).join(" | ")}`);
  p(`- Avg Facebook hold: 5s ${pct(avg(fb.map((x) => holdAt(x.retention, 5))))}, 10s ${pct(avg(fb.map((x) => holdAt(x.retention, 10))))}`);
  p();

  // ---- per reel details
  p(`## Reel details (newest first)`);
  for (const r of newest) {
    p();
    p(`### #${r.n} · ${when(r.publishedAt, true)} · ${r.seconds ? r.seconds + "s" : "length unknown"} · ${fmtNum(totalViews(r))} total views`);
    if (r.yt) {
      p(`- **YouTube**: "${clean(r.yt.title)}" · ${fmtNum(r.yt.views)} views, ${fmtNum(r.yt.likes)} likes, ${fmtNum(r.yt.comments)} comments, engagement ${pct(ytEng(r.yt))} · ${r.yt.url}`);
      if (r.yt.tags?.length) p(`  - Tags: ${r.yt.tags.slice(0, 15).join(", ")}`);
      if (r.yt.description) p(`  - Description: ${clean(r.yt.description).slice(0, 300)}`);
    } else p(`- **YouTube**: not posted / not matched`);
    if (r.ig) {
      p(`- **Instagram**: ${fmtNum(r.ig.views)} views, reach ${fmtNum(r.ig.reach)}, ${fmtNum(r.ig.likes)} likes, ${fmtNum(r.ig.comments)} comments, ${fmtNum(r.ig.shares)} shares, ${fmtNum(r.ig.saves)} saves, avg watch ${fmtS(r.ig.avgWatchS)}${r.seconds && r.ig.avgWatchS != null ? ` (${pct(r.ig.avgWatchS / r.seconds)} of length)` : ""}, engagement ${pct(igEng(r.ig))} · ${r.ig.url}`);
      if (r.ig.caption) p(`  - Caption: ${clean(r.ig.caption).slice(0, 300)}`);
    } else p(`- **Instagram**: not posted / not matched`);
    if (r.fb) {
      const drop = biggestDrop(r.fb.retention);
      p(`- **Facebook**: ${fmtNum(r.fb.views)} plays (${fmtNum(r.fb.replays)} replays), ${fmtNum(r.fb.likes)} likes, ${fmtNum(r.fb.comments)} comments, avg watch ${fmtS(r.fb.avgWatchS)}${r.seconds && r.fb.avgWatchS != null ? ` (${pct(r.fb.avgWatchS / r.seconds)} of length)` : ""}, new followers ${fmtNum(r.fb.followsGained)} · ${r.fb.url}`);
      const rl = retentionLine(r.fb.retention, r.seconds);
      if (rl) p(`  - Retention: ${rl}${drop ? ` (biggest drop at ${drop.s}s: −${Math.round(drop.d * 100)} pts)` : ""}`);
      if (r.fb.caption) p(`  - Caption: ${clean(r.fb.caption).slice(0, 300)}`);
    } else p(`- **Facebook**: not posted / not matched`);
  }
  p();
  p(`---`);
  p(`Machine-readable JSON of the same data: /api/stats?pages=4`);
  p(`Instagram contest entries and comments are not here because this page is public. For the prize wheel, ask the creator for the private contest link (app > Contest > "Copy link for Claude").`);
  return L.join("\n") + "\n";
}
