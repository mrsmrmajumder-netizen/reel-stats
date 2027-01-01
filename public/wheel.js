// Prize wheel. slices: [{ name, space, rings }]. Loaded by contest.html.
// rings: one true/false for each question reel so far, question 1 on the outside. True = answered correctly.

// Middle part of a slice, as degrees clockwise from the top.
function sliceAngle(slices, i, at = 0.5) {
  const total = slices.reduce((a, s) => a + s.space, 0);
  const before = slices.slice(0, i).reduce((a, s) => a + s.space, 0);
  return ((before + slices[i].space * at) / total) * 360;
}

// Which slice is under the pointer when the wheel is turned by "turn" degrees.
function sliceUnderPointer(slices, turn) {
  const total = slices.reduce((a, s) => a + s.space, 0);
  let x = ((((-turn % 360) + 360) % 360) / 360) * total;
  const i = slices.findIndex((s) => (x -= s.space) < 0);
  return i < 0 ? slices.length - 1 : i;
}

// Quick push, then a long natural slow-down. t and result go 0 -> 1.
function spinEase(t, a = 0.07, k = 3.4) {
  const rise = a / 2, fall = (1 - a) / k;
  const p = t < a ? (t * t) / (2 * a) : rise + fall * (1 - Math.pow((1 - t) / (1 - a), k));
  return p / (rise + fall);
}

// Tinted glass: [near the hub, middle, lit edge]
const GLASS = [
  ["#04241c", "#0b5a45", "#2fae86"], // emerald
  ["#071a33", "#124a86", "#4a97dd"], // sapphire
  ["#2b0a14", "#7a1c38", "#d25574"], // garnet
  ["#2a1804", "#80510f", "#e0a548"], // amber
  ["#05262b", "#0c6470", "#3fb8c6"], // teal
  ["#2a0f06", "#87391a", "#e08055"], // copper
];
const toneOf = (i, n) => { // neighbours never match, also where the last slice meets the first
  const c = i % GLASS.length;
  return i === n - 1 && i && c === 0 ? 3 : c;
};

// The question rings of one slice: clear coloured glass when answered, dark glass when not.
// "frame" cuts the seams between them, so each ring looks like its own pane.
const INNER = 0.27; // the rings stop at the logo
function drawRings(g, r, a, sweep, rings) {
  const step = (r * (1 - INNER)) / rings.length, gap = Math.min(2.2, step * 0.2), side = Math.min(1.3, sweep * r * 0.05);
  const tile = (k) => { // a curved pane, with the same gap on every side
    const out = r - k * step - (k ? gap / 2 : 0), inn = r - (k + 1) * step + gap / 2;
    const so = sweep > 6.28 ? 0 : side / out, si = sweep > 6.28 ? 0 : Math.min(sweep * 0.45, side / inn);
    g.moveTo(Math.cos(a + so) * out, Math.sin(a + so) * out);
    g.arc(0, 0, out, a + so, a + sweep - so); g.arc(0, 0, inn, a + sweep - si, a + si, true); g.closePath();
  };
  const edge = (want) => { // light caught on the outer edge of each pane
    g.beginPath();
    rings.forEach((on, k) => { if (on !== want) return; const q = r - k * step - (k ? gap / 2 : 0) - 0.5, o = side / q; g.moveTo(Math.cos(a + o) * q, Math.sin(a + o) * q); g.arc(0, 0, q, a + o, a + sweep - o); });
    g.strokeStyle = want ? "rgba(255,255,255,.42)" : "rgba(255,255,255,.1)"; g.lineWidth = Math.min(1, step * 0.16); g.stroke();
  };
  g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, a, a + sweep); g.closePath(); // seams
  rings.forEach((on, k) => tile(k)); g.fillStyle = "rgba(8,9,12,.62)"; g.fill("evenodd");
  g.beginPath(); rings.forEach((on, k) => on || tile(k)); g.fillStyle = "rgba(13,15,19,.7)"; g.fill();
  g.beginPath(); rings.forEach((on, k) => on && tile(k)); g.fillStyle = "rgba(255,255,255,.07)"; g.fill();
  edge(false); edge(true);
}

// win: index of the winning slice, lit: 0 -> 1 as it lights up
// A slice without a name is BLANK: it keeps its space and its rings. Before the first question it is smoky and empty.
function drawWheel(canvas, slices, win = -1, lit = 0, size = canvas.clientWidth || 340, d = Math.min(3, devicePixelRatio || 1)) {
  const r = size / 2;
  const px = Math.round(size * d);
  if (canvas.width !== px) canvas.width = canvas.height = px;
  const g = canvas.getContext("2d");
  g.setTransform(d, 0, 0, d, r * d, r * d);
  g.clearRect(-r, -r, size, size);
  const total = slices.reduce((a, s) => a + s.space, 0);
  if (!total) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = "#1a1c21"; g.fill(); return; }
  const deep = GLASS.map((c) => {
    const x = g.createRadialGradient(0, 0, r * 0.12, 0, 0, r);
    x.addColorStop(0, c[0]); x.addColorStop(0.62, c[1]); x.addColorStop(0.97, c[2]); x.addColorStop(1, c[1]);
    return x;
  });
  let a = -Math.PI / 2;
  slices.forEach((s, i) => {
    const sweep = (s.space / total) * Math.PI * 2, mine = i === win;
    const path = () => { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, a, a + sweep); g.closePath(); };
    path(); g.fillStyle = deep[toneOf(i, slices.length)]; g.fill();
    // light falls across each pane, so no slice is one flat colour
    const x0 = Math.cos(a) * r * 0.8, y0 = Math.sin(a) * r * 0.8, x1 = Math.cos(a + sweep) * r * 0.8, y1 = Math.sin(a + sweep) * r * 0.8;
    const pane = g.createLinearGradient(x0, y0, sweep > 6 ? -x0 : x1, sweep > 6 ? -y0 : y1);
    pane.addColorStop(0, "rgba(255,255,255,.17)"); pane.addColorStop(0.45, "rgba(255,255,255,.02)"); pane.addColorStop(1, "rgba(0,0,0,.3)");
    path(); g.fillStyle = pane; g.fill();
    if (s.rings?.length) drawRings(g, r, a, sweep, s.rings);
    else if (!s.name) { path(); g.fillStyle = "rgba(16,18,22,.56)"; g.fill(); }
    if (win >= 0 && !mine) { path(); g.fillStyle = "rgba(9,10,13," + 0.68 * lit + ")"; g.fill(); }
    if (mine) {
      g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.6 * lit; // glows in its own colour
      const glow = g.createRadialGradient(0, 0, r * 0.15, 0, 0, r);
      glow.addColorStop(0, "#000"); glow.addColorStop(0.7, GLASS[toneOf(i, slices.length)][1]); glow.addColorStop(1, GLASS[toneOf(i, slices.length)][2]);
      path(); g.fillStyle = glow; g.fill(); g.restore();
    }
    const f = Math.min(14.5, sweep * r * 0.6);
    if (s.name && f >= 6.5) {
      g.save(); g.rotate(a + sweep / 2);
      g.fillStyle = "rgba(255,255,255," + (win >= 0 && !mine ? 0.95 - 0.65 * lit : 0.95) + ")";
      g.shadowColor = s.rings?.length ? "rgba(0,0,0,.85)" : "rgba(0,0,0,.45)"; g.shadowBlur = (s.rings?.length ? 5 : 3) * d; g.shadowOffsetY = d;
      g.textAlign = "right"; g.textBaseline = "middle";
      g.font = "600 " + f + 'px -apple-system, "SF Pro Text", "Segoe UI", Roboto, sans-serif';
      let t = s.name;
      while (t.length > 3 && g.measureText(t).width > r * 0.6) t = t.replace(/…$/, "").slice(0, -1) + "…";
      g.fillText(t, r - 16, 0); g.restore();
    }
    a += sweep;
  });
  if (slices.length > 1) {
    a = -Math.PI / 2;
    for (const s of slices) { // polished edges between the panes
      const x = Math.cos(a) * r, y = Math.sin(a) * r, l = g.createLinearGradient(0, 0, x, y);
      l.addColorStop(0.2, "rgba(255,255,255,0)"); l.addColorStop(1, "rgba(255,255,255,.5)");
      g.beginPath(); g.moveTo(x * 0.2, y * 0.2); g.lineTo(x, y);
      g.strokeStyle = l; g.lineWidth = slices.length > 60 ? 0.5 : 1; g.stroke();
      a += (s.space / total) * Math.PI * 2;
    }
  }
}

// The picture for the WhatsApp community: 1080 x 1350, only the wheel and plain counts.
async function statusPicture({ slices, title, date, big, small, foot }) {
  const c = document.createElement("canvas"), W = (c.width = 1080), H = (c.height = 1350), g = c.getContext("2d");
  const bg = g.createRadialGradient(W / 2, 560, 80, W / 2, 620, 1000);
  bg.addColorStop(0, "#2b2f37"); bg.addColorStop(0.55, "#15171c"); bg.addColorStop(1, "#0b0c0f");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const say = (t, y, font, color) => { g.font = font + ' -apple-system, "SF Pro Display", "Segoe UI", Roboto, sans-serif'; g.fillStyle = color; g.fillText(t, W / 2, y, W - 120); };
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  say(title, 104, "600 50px", "#fff"); say(date, 154, "400 31px", "#b0b4bd");
  const x = W / 2, y = 640, R = 424, r = 390;
  const wheel = document.createElement("canvas"), tiny = document.createElement("canvas");
  drawWheel(wheel, slices.map((s) => ({ name: " ", space: s.space })), -1, 0, 48, 1); // plain colours for the rim: no names or rings
  tiny.width = tiny.height = 48; tiny.getContext("2d").drawImage(wheel, 0, 0);
  drawWheel(wheel, slices, -1, 0, 430, (r * 2) / 430);
  const disc = (rad) => { g.beginPath(); g.arc(x, y, rad, 0, 7); };
  g.save(); g.shadowColor = "rgba(0,0,0,.7)"; g.shadowBlur = 70; g.shadowOffsetY = 36; disc(R); g.fillStyle = "#1a1c21"; g.fill(); g.restore();
  g.save(); disc(R); g.clip(); g.imageSmoothingQuality = "high"; g.drawImage(tiny, x - R - 14, y - R - 14, R * 2 + 28, R * 2 + 28); // soft copy = glass rim
  const rim = g.createLinearGradient(x - 120, y - R, x + 120, y + R);
  rim.addColorStop(0, "rgba(255,255,255,.5)"); rim.addColorStop(0.4, "rgba(255,255,255,.14)"); rim.addColorStop(1, "rgba(255,255,255,.3)");
  g.fillStyle = rim; g.fillRect(x - R, y - R, R * 2, R * 2); g.restore();
  g.drawImage(wheel, x - r, y - r, r * 2, r * 2);
  g.save(); disc(r); g.clip();
  const dome = g.createRadialGradient(x, y - r, 0, x, y - r, r * 1.15);
  dome.addColorStop(0, "rgba(255,255,255,.24)"); dome.addColorStop(0.7, "rgba(255,255,255,.05)"); dome.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = dome; g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
  g.strokeStyle = "rgba(255,255,255,.34)"; g.lineWidth = 2; disc(r); g.stroke(); disc(R - 1); g.stroke();
  const logo = new Image(); logo.src = "/icon-512.png"; await logo.decode();
  g.save(); g.shadowColor = "rgba(0,0,0,.5)"; g.shadowBlur = 34; g.shadowOffsetY = 10; disc(104); g.fillStyle = "#8d929b"; g.fill(); g.restore();
  g.save(); disc(94); g.clip(); g.drawImage(logo, x - 94, y - 94, 188, 188); g.restore();
  say(big, 1176, "600 56px", "#fff"); say(small, 1230, "400 32px", "#c3c6cd"); say(foot, 1296, "400 28px", "#8f949e");
  return new Promise((ok) => c.toBlob(ok, "image/png"));
}
