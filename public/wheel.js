// Prize wheel. slices: [{ name, space }]. Loaded by contest.html.

// Fair pick: chance = space / total. Whole numbers, no rounding bias.
function pickWinner(slices) {
  const total = slices.reduce((a, s) => a + s.space, 0);
  const limit = Math.floor(2 ** 32 / total) * total, box = new Uint32Array(1);
  do crypto.getRandomValues(box); while (box[0] >= limit);
  let x = box[0] % total;
  return slices.findIndex((s) => (x -= s.space) < 0);
}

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

// win: index of the winning slice, lit: 0 -> 1 as it lights up
function drawWheel(canvas, slices, win = -1, lit = 0) {
  const size = canvas.clientWidth || 340, d = Math.min(3, devicePixelRatio || 1), r = size / 2;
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
    if (win >= 0 && !mine) { path(); g.fillStyle = "rgba(9,10,13," + 0.68 * lit + ")"; g.fill(); }
    if (mine) {
      g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.6 * lit; // glows in its own colour
      const glow = g.createRadialGradient(0, 0, r * 0.15, 0, 0, r);
      glow.addColorStop(0, "#000"); glow.addColorStop(0.7, GLASS[toneOf(i, slices.length)][1]); glow.addColorStop(1, GLASS[toneOf(i, slices.length)][2]);
      path(); g.fillStyle = glow; g.fill(); g.restore();
    }
    const f = Math.min(14.5, sweep * r * 0.6);
    if (f >= 6.5) {
      g.save(); g.rotate(a + sweep / 2);
      g.fillStyle = "rgba(255,255,255," + (win >= 0 && !mine ? 0.95 - 0.65 * lit : 0.95) + ")";
      g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 3 * d; g.shadowOffsetY = d;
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
