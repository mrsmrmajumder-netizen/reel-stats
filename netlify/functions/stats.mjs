// Reel stats: fetches YouTube Shorts views/likes and groups each reel with
// its Instagram / Facebook copies (those two are "not connected" for now).
// Serves at /api/stats.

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
      throw new UserError("YouTube er aajker quota shesh. Kal abar cholbe.");
    if (res.status === 400 && /API key/i.test(msg))
      throw new UserError("YouTube API key ta thik na. Netlify te YT_API_KEY check koro.");
    if (res.status === 403)
      throw new UserError("YouTube API key e permission nei: " + msg);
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
  if (!ch) throw new UserError("YT_CHANNEL e channel link ba @handle dao.");

  const chData = await ytGet(
    "/channels",
    { part: "contentDetails,snippet,statistics", ...(ch.id ? { id: ch.id } : { forHandle: ch.handle }) },
    key
  );
  const channel = chData.items?.[0];
  if (!channel) throw new UserError(`YouTube channel paoa jay ni: ${channelInput}`);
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

// Group posts from the three platforms into one "reel" by upload time.
// The same reel goes up on all three at about the same time, so the
// nearest post within the window on each platform is taken as the match.
const MATCH_WINDOW_MS = 12 * 60 * 60 * 1000;

function mergeReels(yt, ig, fb) {
  const reels = yt.map((v) => ({
    key: "yt:" + v.id,
    title: v.title,
    thumb: v.thumb,
    publishedAt: v.publishedAt,
    seconds: v.seconds,
    yt: { views: v.views, likes: v.likes, comments: v.comments, url: v.url },
    ig: null,
    fb: null,
  }));
  for (const [list, slot] of [[ig, "ig"], [fb, "fb"]]) {
    for (const post of list) {
      const t = Date.parse(post.publishedAt);
      let best = null;
      for (const r of reels) {
        if (r[slot]) continue;
        const d = Math.abs(Date.parse(r.publishedAt) - t);
        if (d <= MATCH_WINDOW_MS && (!best || d < best.d)) best = { r, d };
      }
      if (best) best.r[slot] = { views: post.views, likes: post.likes, comments: post.comments, url: post.url };
      else
        reels.push({
          key: slot + ":" + post.id,
          title: post.title,
          thumb: post.thumb,
          publishedAt: post.publishedAt,
          yt: null,
          ig: slot === "ig" ? post : null,
          fb: slot === "fb" ? post : null,
        });
    }
  }
  reels.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return reels;
}

function demoData() {
  const now = Date.now();
  const titles = [
    "Thor er hammer keno uthate pare na Captain?",
    "Loki ki asholei villain?",
    "Iron Man er sesh dialogue er secret",
    "Doctor Strange 14 million future",
    "Spider-Man er suit er hidden detail",
    "Thanos er snap er physics",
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

export default async (req) => {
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
  try {
    const yt = await fetchYouTube(key, channel, pages);
    const reels = mergeReels(yt.videos, [], []);
    return new Response(
      JSON.stringify({
        demo: false,
        updatedAt: new Date().toISOString(),
        channel: yt.channel,
        platforms: { yt: "ok", ig: "not_connected", fb: "not_connected" },
        reels,
        hasMore: yt.hasMore,
        pages,
      }),
      { headers }
    );
  } catch (e) {
    const message = e instanceof UserError ? e.message : "Kichu ekta gondogol hoyeche: " + e.message;
    return new Response(JSON.stringify({ error: message }), { status: 502, headers: { ...headers, "netlify-cdn-cache-control": "no-store" } });
  }
};

export const config = { path: "/api/stats" };

export const _test = { parseChannel, durationSec, mergeReels };
