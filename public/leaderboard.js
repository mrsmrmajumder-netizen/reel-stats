// The leaderboard as a PDF: why each person has the space they have. Loaded by contest.html after wheel.js.
// It never contains questions, correct answers, comment texts or the names of mentioned friends.
// The file is written by hand (plain PDF commands and the built-in Helvetica), so no library is needed.

const PDF_W = 595, PDF_H = 842, PDF_M = 40;
// Letter widths of Helvetica and Helvetica-Bold for the characters from space to ~
const LETTERS = ["278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584",
  "278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584"].map((s) => s.split(" ").map(Number));
const INK = { text: "#f2f3f5", muted: "#a2a7b1", good: "#4cc38a", bad: "#e5677d", warn: "#e2b04a", card: "#1b1d23", line: "#30333c", bg: "#101217" };

function pdfPage() {
  const out = [], rgb = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");
  const plain = (t) => String(t).replace(/[^\x20-\x7e]/g, "?");
  const width = (t, size, bold) => [...plain(t)].reduce((a, c) => a + LETTERS[bold ? 1 : 0][c.charCodeAt(0) - 32], 0) * size / 1000;
  const page = {
    out, width,
    // y is measured from the top. align: 0 left, 0.5 middle, 1 right. Returns where the text ends.
    text(t, x, y, { size = 10, bold = false, color = INK.text, align = 0 } = {}) {
      const w = width(t, size, bold), x0 = x - w * align;
      out.push(`BT /F${bold ? 2 : 1} ${size} Tf ${rgb(color)} rg ${x0.toFixed(2)} ${(PDF_H - y).toFixed(2)} Td (${plain(t).replace(/[\\()]/g, "\\$&")}) Tj ET`);
      return x0 + w;
    },
    box(x, y, w, h, r, fill, stroke) {
      const b = PDF_H - y - h, k = r * 0.4477, n = (...a) => a.map((v) => v.toFixed(2)).join(" ");
      out.push(`${fill ? rgb(fill) + " rg" : ""} ${stroke ? rgb(stroke) + " RG 0.8 w" : ""} ${n(x + r, b)} m ${n(x + w - r, b)} l ${n(x + w - k, b, x + w, b + k, x + w, b + r)} c ${n(x + w, b + h - r)} l ${n(x + w, b + h - k, x + w - k, b + h, x + w - r, b + h)} c ${n(x + r, b + h)} l ${n(x + k, b + h, x, b + h - k, x, b + h - r)} c ${n(x, b + r)} l ${n(x, b + k, x + k, b, x + r, b)} c h ${fill && stroke ? "B" : fill ? "f" : "S"}`);
    },
    line(y) { out.push(`${rgb(INK.line)} RG 0.6 w ${PDF_M} ${PDF_H - y} m ${PDF_W - PDF_M} ${PDF_H - y} l S`); },
    image(x, y, s) { out.push(`q ${s} 0 0 ${s} ${x} ${PDF_H - y - s} cm /Im Do Q`); },
  };
  page.box(0, 0, PDF_W, PDF_H, 0, INK.bg);
  return page;
}

function pdfFile(pages, jpeg, px) {
  const enc = new TextEncoder(), parts = [], at = [];
  let size = 0;
  const add = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, head, stream) => { at[n] = size; add(`${n} 0 obj\n${head}\n`); if (stream) { add("stream\n"); add(stream); add("\nendstream\n"); } add("endobj\n"); };
  add("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((p, i) => `${6 + i * 2} 0 R`).join(" ")}] >>`);
  obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  obj(5, `<< /Type /XObject /Subtype /Image /Width ${px} /Height ${px} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  pages.forEach((p, i) => {
    const s = enc.encode(p.out.join("\n"));
    obj(6 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_W} ${PDF_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im 5 0 R >> >> /Contents ${7 + i * 2} 0 R >>`);
    obj(7 + i * 2, `<< /Length ${s.length} >>`, s);
  });
  const start = size, n = 6 + pages.length * 2;
  add(`xref\n0 ${n}\n0000000000 65535 f \n` + Array.from({ length: n - 1 }, (_, i) => String(at[i + 1]).padStart(10, "0") + " 00000 n \n").join(""));
  add(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}

async function wheelJpeg(slices, px) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), w = document.createElement("canvas"), r = px / 2 - 6;
  c.width = c.height = px;
  g.fillStyle = INK.bg; g.fillRect(0, 0, px, px);
  drawWheel(w, slices, -1, 0, 430, (r * 2) / 430);
  g.drawImage(w, 6, 6, r * 2, r * 2);
  const disc = (q) => { g.beginPath(); g.arc(px / 2, px / 2, q, 0, 7); };
  disc(r); g.strokeStyle = "rgba(255,255,255,.4)"; g.lineWidth = 3; g.stroke();
  const logo = new Image(); logo.src = "/icon-512.png"; await logo.decode();
  disc(r * 0.26); g.fillStyle = "#8d929b"; g.fill();
  const q = r * 0.235; disc(q); g.save(); g.clip(); g.drawImage(logo, px / 2 - q, px / 2 - q, q * 2, q * 2); g.restore();
  return new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.9))).arrayBuffer());
}

// data: what /api/contest answers.
async function leaderboardPdf(data, slices, now = new Date()) {
  const on = data.entries.filter((e) => e.space).sort((a, b) => b.space - a.space), total = on.reduce((a, e) => a + e.space, 0);
  const few = data.entries.filter((e) => e.status === "NEEDS MORE MENTIONS"), out = data.entries.filter((e) => e.status === "DISQUALIFIED").length;
  const asked = data.questions.filter((q) => q.out), R = PDF_W - PDF_M, num = (v) => (v / 1e4).toFixed(2), count = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const date = now.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
  const pages = [];
  const next = () => { const p = pdfPage(); pages.push(p); return p; };

  // page 1: the wheel and how the space is worked out
  let p = next();
  p.text("PMRisHERE Marvel Contest", PDF_M, 62, { size: 23, bold: true });
  p.text("Leaderboard, " + date + " (Bangladesh time)", PDF_M, 82, { size: 11, color: INK.muted });
  p.image((PDF_W - 330) / 2, 104, 330);
  p.text(`${on.length} ${on.length === 1 ? "person" : "people"} on the wheel`, PDF_W / 2, 462, { size: 17, bold: true, align: 0.5 });
  p.text(`${asked.length} of ${data.rules.questions} questions out so far`, PDF_W / 2, 480, { size: 11, color: INK.muted, align: 0.5 });
  p.box(PDF_M, 502, PDF_W - PDF_M * 2, 228, 14, INK.card, INK.line);
  let y = 530;
  p.text("How the space is worked out", PDF_M + 20, y, { size: 14, bold: true });
  const fact = (title, lines) => { y += 22; p.text(title, PDF_M + 20, y, { bold: true, size: 10.5, color: INK.good }); lines.forEach((l, i) => p.text(l, PDF_M + 150, y + i * 14, { size: 10.5 })); y += (lines.length - 1) * 14; };
  fact("Start: 1", ["Everyone with at least 3 valid mentions gets the same start."]);
  fact("Answers: up to +2", ["Correct answers divided by the questions out so far, times 2.", "A wrong or missing answer adds nothing."]);
  fact("Mentions: up to +1", ["Extra friends after the first 3: extra / (extra + 12).", "Only the announcement reel counts. Each friend counts once.", "At most 3 from one comment (5 before 1 January, 2:01 AM)."]);
  fact("Share of the wheel", ["Your space divided by the space of everyone on the wheel.", "A bigger share is a bigger chance in the spin."]);
  fact("Final spin", ["31 January 2027. To be in it: follow, like the announcement", `reel and get all ${data.rules.questions} answers correct.`]);

  // the people
  const H = asked.length > 30 ? 74 : asked.length ? 64 : 46, TOP = 108, END = 786;
  const head = (title) => {
    p = next(); p.text(title, PDF_M, 56, { size: 17, bold: true });
    if (asked.length && title !== "Not on the wheel yet") {
      let x = PDF_M;
      for (const [c, l] of [[INK.good, "Correct"], [INK.bad, "Wrong"], [INK.warn, "Being checked"], [INK.line, "No answer"]]) { p.box(x, 70, 9, 9, 2, c); x = p.text(l, x + 14, 78, { size: 9, color: INK.muted }) + 16; }
      p.text("Each box is one question", R, 78, { size: 9, color: INK.muted, align: 1 });
    }
    p.line(92); y = TOP;
  };
  on.forEach((e, i) => {
    if (!i || y + H > END) head("Leaderboard");
    p.text(String(i + 1), PDF_M, y + 7, { size: 12, color: INK.muted });
    p.text("@" + e.user, PDF_M + 32, y + 7, { size: 13, bold: true });
    p.text(`${num(e.space)}x`, R, y + 7, { size: 14, bold: true, align: 1 });
    p.text(`${((e.space / total) * 100).toFixed(1)}% of the wheel`, R - 52, y + 7, { size: 9.5, color: INK.muted, align: 1 });
    const s = { size: 9.5, color: INK.muted }, g = { size: 9.5, bold: true, color: INK.good };
    let x = p.text("Start 1.00", PDF_M + 32, y + 22, s);
    x = p.text("+" + num(e.parts.answers), p.text(`${e.correct} of ${asked.length} correct`, x + 12, y + 22, s) + 4, y + 22, g);
    x = p.text("+" + num(e.parts.mentions), p.text(count(e.mentions, "mention"), x + 12, y + 22, s) + 4, y + 22, g);
    const say = (v) => v === true ? "yes" : v === false ? "no" : "not checked";
    p.text(`Follow: ${say(e.follow)}   Like: ${say(e.like)}`, x + 12, y + 22, s);
    asked.forEach((q, k) => {
      const r = e.answers[q.n - 1].result, c = { correct: INK.good, wrong: INK.bad, check: INK.warn }[r];
      const bx = PDF_M + 32 + k * 15.9;
      p.box(bx, y + 29, 14, 13, 3, c || INK.card, c ? null : INK.line);
      p.text(String(q.n), bx + 7, y + 38.2, { size: 7, bold: true, align: 0.5, color: c ? INK.bg : INK.muted });
    });
    y += H; p.line(y - 15);
  });
  if (few.length || out) {
    if (!on.length || y + 90 > END) head("Not on the wheel yet");
    else { y += 14; p.text("Not on the wheel yet", PDF_M, y, { size: 14, bold: true }); y += 20; }
    if (few.length) { p.text("These people need at least 3 valid mentions.", PDF_M, y, { size: 9.5, color: INK.muted }); y += 18; }
    few.forEach((e, i) => {
      if (i % 2 === 0 && i) y += 16;
      if (y > END && i % 2 === 0) head("Not on the wheel yet");
      p.text(count(e.mentions, "mention"), p.text("@" + e.user, PDF_M + (i % 2) * 262, y, { size: 10 }) + 6, y, { size: 9, color: INK.muted });
    });
    if (out) p.text(`${out} disqualified`, PDF_M, y + 20, { size: 9.5, color: INK.muted });
  }
  pages.forEach((q, i) => { q.text("Instagram @" + data.me, PDF_M, 818, { size: 9, color: INK.muted }); q.text(`Page ${i + 1} of ${pages.length}`, R, 818, { size: 9, color: INK.muted, align: 1 }); });
  return pdfFile(pages, await wheelJpeg(slices, 1000), 1000);
}
