// Local test server (Netlify er moto): node dev.mjs  ->  http://localhost:8888
// .env file theke YT_API_KEY ar YT_CHANNEL pore. .env kokhono upload korbe na.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const envFile = join(root, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const { default: stats } = await import("./netlify/functions/stats.mjs");
const types = { ".html": "text/html", ".png": "image/png", ".webmanifest": "application/manifest+json", ".js": "text/javascript" };
const port = Number(process.env.PORT) || 8888;

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname === "/api/stats" || url.pathname.startsWith("/claude")) {
    const r = await stats(new Request(url));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(await r.text());
  }
  const p = normalize(join(root, "public", url.pathname === "/" ? "index.html" : url.pathname));
  if (!p.startsWith(join(root, "public"))) { res.writeHead(403); return res.end(); }
  try {
    const body = await readFile(p);
    res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" });
    res.end(body);
  } catch { res.writeHead(404); res.end("not found"); }
}).listen(port, () => console.log(`Reel Stats: http://localhost:${port}`));
