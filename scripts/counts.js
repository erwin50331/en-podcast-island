#!/usr/bin/env node
/* Counts the shows and episodes the site actually shows (same rule as the app: liveShows() / allEps(),
   so hidden packs, Spotify-less episodes and empty shows are left out) and writes data/counts.json.
   intro.html reads that file, so its numbers follow the question bank without hand edits.

   README text/images and the promo videos can't update themselves, so they use rounded-down numbers
   ("50+ 個節目・1,000+ 集"). FIXED below is what they say now. When the bank crosses the next step
   (shows: every 10, episodes: every 500) counts.json gets "stale": true and the weekly task tells Erwin.
   After updating README / videos, raise FIXED to match.

   Run: node scripts/counts.js   (needs the playwright package; Chromium is launched headless) */
const { chromium } = require("playwright");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

(async () => {

const FIXED = { shows: 40, eps: 1000 };
const STEP = { shows: 10, eps: 500 };

const root = path.resolve(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
const srv = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => srv.listen(0, "127.0.0.1", r));
const port = srv.address().port;

const browser = await chromium.launch();
const page = await browser.newPage();
// only our own files matter; skip Spotify, fonts, Firebase etc.
await page.route("**/*", r => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));
await page.addInitScript(() => { try { navigator.serviceWorker.register = () => new Promise(() => {}); } catch (e) {} });
await page.goto(`http://127.0.0.1:${port}/index.html`);
await page.waitForFunction(() => typeof allEps === "function" && allEps().length > 100, null, { timeout: 60000 });
const c = await page.evaluate(() => {
  const ls = liveShows(), isle = {}, accent = {};
  for (const r of REG) {
    const ss = ls.filter(s => showIsle(s) === r.id);
    isle[r.id] = { shows: ss.length, eps: ss.reduce((a, s) => a + showN(s.id), 0) };
  }
  for (const s of ls) accent[s.accent] = (accent[s.accent] || 0) + 1;
  return { shows: ls.length, eps: allEps().length, isle, accent };
});
await browser.close();
srv.close();

const floor = (n, k) => Math.floor(n / k) * k;
c.fixed = FIXED;
c.next = { shows: floor(c.shows, STEP.shows), eps: floor(c.eps, STEP.eps) };
c.stale = c.next.shows > FIXED.shows || c.next.eps > FIXED.eps;

const out = path.join(root, "data/counts.json");
const txt = JSON.stringify(c) + "\n";
const old = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "";
if (old !== txt) fs.writeFileSync(out, txt);
console.log(txt.trim());
if (c.stale) console.log(`README / 宣傳片的數字該更新了：${c.next.shows}+ 個節目・${c.next.eps.toLocaleString("en")}+ 集（目前寫 ${FIXED.shows}+・${FIXED.eps}+）`);
process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
