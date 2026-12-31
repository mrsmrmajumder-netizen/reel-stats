// Reel stats: fetches YouTube Shorts views/likes and groups each reel with
// its Instagram / Facebook copies (those two are "not connected" for now).
// Serves at /api/stats.

import { buildReport } from "../report.mjs";

const YT = "https://www.googleapis.com/youtube/v3";

function env(name) {
  try {
    if (typeof Netlify !== "undefined") return Netlify.env.get(name);
  } catch {}
  return process.env[name];
}

class UserError extends Error {}

async function ytGet(path, params, key) {
  const url = new URL(YT + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("key", key);
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = data?.error?.errors?.[0]?.reason || "";
    const msg = data?.error?.message || `HTTP ${res.status}`;
    if (reason === "quotaExceeded" || reason === "dailyLimitExceeded")
      throw new UserError("YouTube daily quota is used up. It will work again tomorrow.");
    if (res.status === 400 && /API key/i.test(msg))
      throw new UserError("The YouTube API key is invalid. Check YT_API_KEY in Netlify.");
    if (res.status === 403)
      throw new UserError("The YouTube API key is not allowed: " + msg);
    throw new UserError("YouTube error: " + msg);
  }
  return data;
}

// Accepts "@handle", "https://youtube.com/@handle", ".../channel/UCxxxx" or "UCxxxx".
function parseChannel(input) {
  const s = (input || "").trim();
  if (!s) return null;
  const idMatch = s.match(/(UC[\w-]{22})/);
  if (idMatch) return { id: idMatch[1] };
  const handleMatch = s.match(/@([\w.\-·]+)/);
  if (handleMatch) return { handle: "@" + handleMatch[1] };
  if (/^[\w.\-]+$/.test(s)) return { handle: "@" + s };
  return null;
}

// ISO 8601 duration (PT1M5S) -> seconds
function durationSec(iso) {
  const m = (iso || "").match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

const num = (v) => (v === undefined || v === null ? null : Number(v));

async function fetchYouTube(key, channelInput, pages) {
  const ch = parseChannel(channelInput);
  if (!ch) throw new UserError("Set YT_CHANNEL to your channel link or @handle.");

  const chData = await ytGet(
    "/channels",
    { part: "contentDetails,snippet,statistics", ...(ch.id ? { id: ch.id } : { forHandle: ch.handle }) },
    key
  );
  const channel = chData.items?.[0];
  if (!channel) throw new UserError(`YouTube channel not found: ${channelInput}`);
  const uploads = channel.contentDetails.relatedPlaylists.uploads;

  const ids = [];
  let pageToken;
  for (let p = 0; p < pages; p++) {
    const pl = await ytGet(
      "/playlistItems",
      { part: "contentDetails", playlistId: uploads, maxResults: "50", ...(pageToken ? { pageToken } : {}) },
      key
    );
    for (const it of pl.items || []) ids.push(it.contentDetails.videoId);
    pageToken = pl.nextPageToken;
    if (!pageToken) break;
  }

  const videos = [];
  for (let i = 0; i < ids.length; i += 50) {
    const v = await ytGet(
      "/videos",
      { part: "snippet,statistics,contentDetails", id: ids.slice(i, i + 50).join(",") },
      key
    );
    for (const it of v.items || []) {
      const t = it.snippet.thumbnails || {};
      videos.push({
        id: it.id,
        title: it.snippet.title,
        publishedAt: it.snippet.publishedAt,
        thumb: (t.high || t.medium || t.default || {}).url || `https://i.ytimg.com/vi/${it.id}/hqdefault.jpg`,
        seconds: durationSec(it.contentDetails.duration),
        views: num(it.statistics.viewCount),
        likes: num(it.statistics.likeCount), // null when likes are hidden
        comments: num(it.statistics.commentCount),
        description: (it.snippet.description || "").slice(0, 800),
        tags: it.snippet.tags || [],
        url: `https://youtube.com/shorts/${it.id}`,
      });
    }
  }

  return {
    channel: {
      title: channel.snippet.title,
      thumb: channel.snippet.thumbnails?.default?.url,
      subscribers: channel.statistics.hiddenSubscriberCount ? null : num(channel.statistics.subscriberCount),
    },
    videos,
    hasMore: Boolean(pageToken),
  };
}

// ---------- Meta (Instagram + Facebook Page) ----------
// One Page access token covers both: the Page's own reels and the
// Instagram professional account linked to that Page.

function graphBase() {
  return `https://graph.facebook.com/${env("GRAPH_VERSION") || "v27.0"}`;
}

async function graphGet(path, params, token, label) {
  const url = new URL(path.startsWith("http") ? path : graphBase() + path);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  if (!url.searchParams.has("access_token")) url.searchParams.set("access_token", token);
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const e = data.error || {};
    if (e.code === 190) throw new UserError(`${label}: Meta token expired or invalid. Make a new META_PAGE_TOKEN.`);
    if (e.code === 10 || e.code === 200)
      throw new UserError(`${label}: permission missing (${e.message || "no detail"}).`);
    if (e.code === 4 || e.code === 17 || e.code === 32)
      throw new UserError(`${label}: Meta rate limit hit. Try again in a few minutes.`);
    throw new UserError(`${label}: ${e.message || "HTTP " + res.status}`);
  }
  return data;
}

async function metaIds(token) {
  // With a Page token, /me is the Page itself.
  const page = await graphGet("/me", { fields: "id,name,followers_count,instagram_business_account{id,username,followers_count}" }, token, "Facebook");
  return {
    pageId: env("FB_PAGE_ID") || page.id,
    pageName: page.name,
    pageFollowers: num(page.followers_count),
    ig: page.instagram_business_account || null,
  };
}

const insightValue = (ins, names) => {
  for (const name of names) {
    const m = (ins?.data || []).find((x) => x.name === name);
    const v = m?.values?.[0]?.value ?? m?.total_value?.value;
    if (typeof v === "number") return v;
  }
  return null;
};

const IG_METRICS = "views,reach,shares,saved,ig_reels_avg_watch_time,ig_reels_video_view_total_time";

async function fetchInstagram(token, igId, max = 50) {
  const fields = "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,thumbnail_url";
  const data = await graphGet(`/${igId}/media`, { fields, limit: String(max) }, token, "Instagram");
  const reels = (data.data || []).filter((m) => m.media_product_type === "REELS" || m.media_type === "VIDEO");
  // Views per reel come from insights; one call each, run in parallel.
  return Promise.all(
    reels.map(async (m) => {
      let views = null;
      let ins = null;
      try {
        ins = await graphGet(`/${m.id}/insights`, { metric: IG_METRICS }, token, "Instagram insights");
      } catch {
        try { ins = await graphGet(`/${m.id}/insights`, { metric: "views" }, token, "Instagram insights"); } catch {}
      }
      views = insightValue(ins, ["views", "plays"]);
      const ms = (x) => (x == null ? null : Math.round(x / 100) / 10); // ms -> seconds, 1 decimal
      return {
        id: m.id,
        title: (m.caption || "").split("\n")[0].slice(0, 120) || "Instagram reel",
        caption: m.caption || "",
        reach: insightValue(ins, ["reach"]),
        shares: insightValue(ins, ["shares"]),
        saves: insightValue(ins, ["saved"]),
        avgWatchS: ms(insightValue(ins, ["ig_reels_avg_watch_time"])),
        totalWatchS: ms(insightValue(ins, ["ig_reels_video_view_total_time"])),
        thumb: m.thumbnail_url || null,
        publishedAt: m.timestamp,
        views,
        likes: num(m.like_count),
        comments: num(m.comments_count),
        url: m.permalink,
      };
    })
  );
}

async function fetchFacebook(token, pageId, max = 50) {
  const fields = "id,description,created_time,permalink_url,picture,length,views,post_id,likes.summary(true).limit(0),comments.summary(true).limit(0)";
  const data = await graphGet(`/${pageId}/video_reels`, { fields, limit: String(max) }, token, "Facebook");
  // A reel's created_time is when it was uploaded/scheduled. The time it went
  // live (what lines up with YouTube and Instagram) is on its Page post.
  const postTime = {}; // video id -> time its Page post went live
  try {
    const posts = await graphGet(
      `/${pageId}/posts`,
      { fields: "created_time,attachments{target{id}}", limit: "100" },
      token,
      "Facebook posts"
    );
    for (const p of posts.data || []) {
      const vid = p.attachments?.data?.[0]?.target?.id;
      if (vid) postTime[vid] = p.created_time;
    }
  } catch {}
  return Promise.all(
    (data.data || []).map(async (v) => {
      // The video's own view count works for every length; the reel "plays"
      // insights are missing on longer videos (over ~90s).
      let views = num(v.views);
      let ins = null;
      try {
        ins = await graphGet(`/${v.id}/video_insights`, {}, token, "Facebook insights");
        views ??= insightValue(ins, ["fb_reels_total_plays", "blue_reels_play_count", "post_video_views", "total_video_views"]);
      } catch {}
      const ms = (x) => (x == null ? null : Math.round(x / 100) / 10);
      const ret = (ins?.data || []).find((x) => x.name === "post_video_retention_graph")?.values?.[0]?.value;
      const permalink = v.permalink_url || "";
      return {
        id: v.id,
        title: (v.description || "").split("\n")[0].slice(0, 120) || "Facebook reel",
        thumb: v.picture || null,
        publishedAt: postTime[v.id] || v.created_time,
        seconds: typeof v.length === "number" ? v.length : null,
        views,
        caption: v.description || "",
        replays: insightValue(ins, ["fb_reels_replay_count"]),
        avgWatchS: ms(insightValue(ins, ["post_video_avg_time_watched"])),
        totalWatchS: ms(insightValue(ins, ["post_video_view_time"])),
        followsGained: insightValue(ins, ["post_video_followers"]),
        retention: ret && typeof ret === "object" ? ret : null,
        likes: num(v.likes?.summary?.total_count),
        comments: num(v.comments?.summary?.total_count),
        url: permalink.startsWith("http") ? permalink : "https://www.facebook.com" + permalink,
      };
    })
  );
}

// Group posts from the three platforms into one "reel" by upload time.
// The same reel goes up on all three at about the same time, so the
// nearest post within the window on each platform is taken as the match.
// Titles differ per platform, so matching is by time only. Closest pairs are
// matched first across all posts, so one late post can't steal another's slot.
const LENGTH_TOLERANCE_S = 1.5;
const SAME_TIME_MS = 30 * 60 * 1000;

// Share of words two titles have in common (0..1), ignoring case, emoji, hashtags.
function titleSim(a, b) {
  const words = (s) => new Set(String(s || "").toLowerCase().replace(/#\S+/g, " ").match(/[\p{L}\p{N}']+/gu) || []);
  const A = words(a), B = words(b);
  if (A.size < 2 || B.size < 2) return 0;
  // Episode numbers must agree: "Road to Doomsday 21" is not "... 22".
  const nums = (S) => [...S].filter((w) => /^\d+$/.test(w)).map(Number).sort().join();
  if (nums(A) !== nums(B)) return 0;
  let same = 0;
  for (const w of A) if (B.has(w)) same++;
  return same / Math.min(A.size, B.size);
}

function mergeReels(yt, ig, fb, windowHours = 3) {
  const MATCH_WINDOW_MS = windowHours * 60 * 60 * 1000;
  const reels = yt.map((v) => ({
    key: "yt:" + v.id,
    title: v.title,
    thumb: v.thumb,
    publishedAt: v.publishedAt,
    seconds: v.seconds,
    yt: { views: v.views, likes: v.likes, comments: v.comments, url: v.url, title: v.title, description: v.description, tags: v.tags },
    ig: null,
    fb: null,
  }));
  const stat = (p) => { const { id, publishedAt, title, ...rest } = p; return { ...rest, title, publishedAt, thumb: p.thumb || null }; };
  for (const [list, slot] of [[ig, "ig"], [fb, "fb"]]) {
    const pairs = [];
    list.forEach((post, pi) => {
      const t = Date.parse(post.publishedAt);
      reels.forEach((r, ri) => {
        const d = Math.abs(Date.parse(r.publishedAt) - t);
        const bothLen = post.seconds > 0 && r.seconds > 0;
        if (bothLen) {
          // Same video = same length (YouTube rounds to whole seconds).
          // Tier 0: went live at the same time AND same length: certain.
          // Tier 1: posted late: length decides among reels still unmatched,
          //         and a late post can't go live well before the reel did.
          const ld = Math.abs(post.seconds - r.seconds);
          if (ld > LENGTH_TOLERANCE_S) return;
          // Same caption and same length: the same reel, even when it went up earlier.
          const sameCaption = d <= 7 * 86400000 && Math.max(titleSim(post.title, r.title), titleSim(post.title, r.ig?.title)) >= 0.8;
          if (d <= SAME_TIME_MS || sameCaption) pairs.push({ pi, ri, d, ld, tier: 0 });
          else if (t >= Date.parse(r.publishedAt) - SAME_TIME_MS) pairs.push({ pi, ri, d, ld, tier: 1 });
        } else if (d <= MATCH_WINDOW_MS) pairs.push({ pi, ri, d, ld: 0, tier: 0 });
        else if (d <= 7 * 86400000) {
          // Posted hours apart (no length to compare): same caption = same reel.
          const sim = titleSim(post.title, r.title);
          if (sim >= 0.6) pairs.push({ pi, ri, d, ld: 1 - sim, tier: 1 });
        }
      });
    });
    pairs.sort((a, b) => a.tier - b.tier || (a.tier === 0 ? a.d - b.d : a.ld - b.ld || a.d - b.d));
    const usedPost = new Set();
    for (const { pi, ri, d } of pairs) {
      if (usedPost.has(pi) || reels[ri][slot]) continue;
      reels[ri][slot] = stat(list[pi]);
      usedPost.add(pi);
    }
    list.forEach((post, pi) => {
      if (usedPost.has(pi)) return;
      reels.push({
        key: slot + ":" + post.id,
        title: post.title,
        thumb: post.thumb,
        publishedAt: post.publishedAt,
        seconds: post.seconds ?? null,
        yt: null,
        ig: slot === "ig" ? stat(post) : null,
        fb: slot === "fb" ? stat(post) : null,
      });
    });
  }
  reels.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return reels;
}

function demoData() {
  const now = Date.now();
  const titles = [
    "Why can Cap lift the hammer?",
    "Is Loki really a villain?",
    "The secret of Tony's last line",
    "Strange and the 14 million futures",
    "Hidden detail in the Spider-Man suit",
    "The physics of the snap",
  ];
  const reels = titles.map((title, i) => {
    const base = Math.round(80000 / (i + 1) + (i * 3137) % 9000);
    return {
      key: "demo" + i,
      title,
      thumb: null,
      publishedAt: new Date(now - i * 86400000 * 1.5 - 3600000).toISOString(),
      seconds: 45,
      yt: { views: base, likes: Math.round(base * 0.06), comments: Math.round(base * 0.004), url: "#" },
      ig: { views: Math.round(base * 1.7), likes: Math.round(base * 0.09), comments: Math.round(base * 0.006), url: "#" },
      fb: { views: Math.round(base * 0.8), likes: Math.round(base * 0.03), comments: Math.round(base * 0.002), url: "#" },
    };
  });
  return {
    demo: true,
    updatedAt: new Date().toISOString(),
    channel: { title: "Demo channel", subscribers: 12500 },
    platforms: { yt: "demo", ig: "demo", fb: "demo" },
    reels,
    hasMore: false,
  };
}

async function apiStats(req) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "netlify-cdn-cache-control": "public, s-maxage=30",
  };
  const url = new URL(req.url);
  const key = env("YT_API_KEY");
  const channel = env("YT_CHANNEL");

  if (url.searchParams.get("demo") === "1" || !key || !channel) {
    const d = demoData();
    if (!key || !channel) d.missing = [!key && "YT_API_KEY", !channel && "YT_CHANNEL"].filter(Boolean);
    return new Response(JSON.stringify(d), { headers });
  }

  const pages = Math.min(Math.max(parseInt(url.searchParams.get("pages") || "1", 10) || 1, 1), 4);
  const metaLimit = Math.min(50 * pages, 100);
  const metaToken = env("META_PAGE_TOKEN");
  const errMsg = (e) => (e instanceof UserError ? e.message : "Something went wrong: " + e.message);

  const platforms = { yt: "ok", ig: "not_connected", fb: "not_connected" };
  const errors = {};
  let ytRes = { videos: [], channel: null, hasMore: false };
  let igList = [];
  let fbList = [];
  let meta = null;

  const ytJob = fetchYouTube(key, channel, pages).then(
    (r) => (ytRes = r),
    (e) => { platforms.yt = "error"; errors.yt = errMsg(e); }
  );

  const metaJob = !metaToken
    ? Promise.resolve()
    : metaIds(metaToken).then(
        async (ids) => {
          meta = { page: ids.pageName, pageFollowers: ids.pageFollowers, ig: ids.ig?.username || null, igFollowers: num(ids.ig?.followers_count) };
          const jobs = [
            fetchFacebook(metaToken, ids.pageId, metaLimit).then(
              (r) => { fbList = r; platforms.fb = "ok"; },
              (e) => { platforms.fb = "error"; errors.fb = errMsg(e); }
            ),
          ];
          if (ids.ig) {
            jobs.push(
              fetchInstagram(metaToken, ids.ig.id, metaLimit).then(
                (r) => { igList = r; platforms.ig = "ok"; },
                (e) => { platforms.ig = "error"; errors.ig = errMsg(e); }
              )
            );
          } else {
            platforms.ig = "error";
            errors.ig = "Instagram: no professional Instagram account is linked to this Facebook Page.";
          }
          await Promise.all(jobs);
        },
        (e) => {
          platforms.ig = platforms.fb = "error";
          errors.ig = errors.fb = errMsg(e);
        }
      );

  await Promise.all([ytJob, metaJob]);

  if (!Object.values(platforms).includes("ok")) {
    const message = Object.values(errors)[0] || "No platform returned data.";
    return new Response(JSON.stringify({ error: message, errors }), {
      status: 502,
      headers: { ...headers, "netlify-cdn-cache-control": "no-store" },
    });
  }

  const windowHours = Number(env("MATCH_WINDOW_HOURS")) || 3;
  // Only count reels from START_DATE on (default 1 Dec 2026).
  const start = Date.parse(env("START_DATE") || "2026-12-01T00:00:00+06:00");
  const since = (list) => (Number.isNaN(start) ? list : list.filter((p) => Date.parse(p.publishedAt) >= start));
  const reels = mergeReels(since(ytRes.videos), since(igList), since(fbList), windowHours);
  return new Response(
    JSON.stringify({
      demo: false,
      updatedAt: new Date().toISOString(),
      channel: ytRes.channel || { title: meta?.page || "Reel Stats" },
      meta,
      platforms,
      errors,
      reels,
      hasMore: ytRes.hasMore,
      pages,
    }),
    { headers }
  );
}

// /claude: the same data as a plain-text report an AI can read from a link.
export default async (req) => {
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/claude")) return apiStats(req);
  const statsUrl = new URL("/api/stats?pages=4", url);
  const res = await apiStats(new Request(statsUrl));
  const data = await res.json();
  const body = data.error ? `# Reel report unavailable\n\n${data.error}\n` : buildReport(data);
  return new Response(body, {
    status: data.error ? 502 : 200,
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "no-store",
      "netlify-cdn-cache-control": "public, s-maxage=120",
      "x-robots-tag": "noindex",
    },
  });
};

export const config = { path: ["/api/stats", "/claude", "/claude.md"] };

export { env, UserError, graphGet, metaIds };

export const _test = { titleSim, parseChannel, durationSec, mergeReels, insightValue };
