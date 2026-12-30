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

const WHEEL_COLORS = ["#1f7a4d", "#c8932b", "#28518f", "#a63a3a", "#5b4a8a", "#1f7f88", "#8a5a2b"];

function drawWheel(canvas, slices) {
  const size = canvas.clientWidth || 340, d = Math.min(3, devicePixelRatio || 1), r = size / 2;
  canvas.width = canvas.height = Math.round(size * d);
  const g = canvas.getContext("2d");
  g.scale(d, d);
  g.translate(r, r);
  const total = slices.reduce((a, s) => a + s.space, 0);
  if (!total) { g.fillStyle = "#23252d"; g.arc(0, 0, r - 2, 0, 7); g.fill(); return; }
  let a = -Math.PI / 2;
  slices.forEach((s, i) => {
    const w = (s.space / total) * Math.PI * 2;
    let c = i % WHEEL_COLORS.length;
    if (i && i === slices.length - 1 && c === 0) c = 3; // last slice must not match the first
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r - 2, a, a + w); g.closePath();
    g.fillStyle = WHEEL_COLORS[c]; g.fill();
    if (slices.length > 1) { g.strokeStyle = "rgba(14,15,19,.55)"; g.lineWidth = 1; g.stroke(); }
    const px = Math.min(15, w * r * 0.62);
    if (px >= 6) {
      g.save(); g.rotate(a + w / 2); g.fillStyle = "#fff"; g.textAlign = "right"; g.textBaseline = "middle";
      g.font = `600 ${px}px system-ui, sans-serif`;
      let t = "@" + s.name;
      while (t.length > 4 && g.measureText(t).width > r * 0.68) t = t.slice(0, -2) + "…";
      g.fillText(t, r - 12, 0); g.restore();
    }
    a += w;
  });
  g.beginPath(); g.arc(0, 0, r * 0.11, 0, 7); g.fillStyle = "#0e0f13"; g.fill();
}
