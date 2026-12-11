/* Podcast 闖關島・每日蓋島提醒（Cloudflare Worker）
   - API：網站的「每日提醒」頁把推播訂閱、提醒時間、時區和一點點遊戲狀態（暱稱、等級動物、最近聽的節目、今天打卡了沒、請假日）存進 D1。
   - 排程：每 15 分鐘跑一次，找出「現在剛好到提醒時間、今天還沒打卡、今天還沒收過、不在請假」的玩家，各發一則 Web Push。
   - 不用任何套件：VAPID 簽章（ES256）和內容加密（RFC 8291 aes128gcm）都用 Workers 內建的 WebCrypto。
   需要的設定：D1 綁定 DB（wrangler.toml）。VAPID 金鑰第一次用到時由 Worker 自己產生、存在 D1 的 meta 表，私鑰不經過任何人。
   網站透過 Cloudflare Pages 的服務綁定（functions/api/push/）呼叫這裡，所以不用公開 workers.dev 網址。 */

/* ---------- VAPID 金鑰：存在 D1，沒有就產生一組 ---------- */
let VAPID = null;
async function vapidKeys(env) {
  if (VAPID) return VAPID;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)").run();
  const row = await env.DB.prepare("SELECT v FROM meta WHERE k='vapid'").first();
  if (row) return (VAPID = JSON.parse(row.v));
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pub = b64u(await crypto.subtle.exportKey("raw", kp.publicKey));
  const v = { pub, d: jwk.d };
  await env.DB.prepare("INSERT OR IGNORE INTO meta (k, v) VALUES ('vapid', ?)").bind(JSON.stringify(v)).run();
  const again = await env.DB.prepare("SELECT v FROM meta WHERE k='vapid'").first(); // 兩個請求同時產生時，以先寫進去的為準
  return (VAPID = JSON.parse(again.v));
}

/* ---------- 21 句輪替句子（編號沿用 Erwin 審過的清單） ---------- */
const LINES = [
  { n: 1, t: "小島在等你喔，今天聽一集嗎？🐶" },
  { n: 2, t: "嗨～島上的風很舒服，要不要來散個步？🌿" },
  { n: 3, t: "今天也來蓋一點點島吧，一集就好 🏝️" },
  { n: 4, t: "泡杯茶，配一集 podcast 剛剛好 ☕" },
  { n: 5, t: "你的島靜靜在這裡，有空就回來看看 🌙" },
  { n: 6, t: "耳機準備好了嗎？小島開門囉 🎧" },
  { n: 9, t: "嘿 {nick}，來替小島添一塊磚吧 🧱", need: (c) => c.nick },
  { n: 10, t: "你的{animal}在碼頭等你回來 ⛵", need: (c) => c.animal },
  { n: 11, t: "{animal}說：今天想跟你一起聽英文 💬", need: (c) => c.animal },
  { n: 12, t: "{animal}已經把小椅子擺好了，就等你坐下來 🪑", need: (c) => c.animal },
  { n: 13, t: "昨天聽了 {show}，今天要不要換個口味？", need: (c, d) => c.show && c.showDate === d.yesterday },
  { n: 14, t: "{newShow} 有新的一集喔，要來聽聽看嗎？", need: (c) => c.newShow },
  { n: 15, t: "上次的 {partShow} 聽到一半，要接著聽嗎？", need: (c) => c.partShow },
  { n: 16, t: "再一點點就升到 Lv{next} 了，小島好期待 ✨", need: (c) => c.near && c.next },
  { n: 17, t: "島上的花今天開了，來看看吧 🌸" },
  { n: 18, t: "今天多學一個片語，小島就多一棵樹 🌳" },
  { n: 19, t: "早安！通勤路上來一集吧 🚌", need: (c, d) => d.hour >= 5 && d.hour < 11 },
  { n: 20, t: "午休小空檔，聽個十分鐘也很好 🍱", need: (c, d) => d.hour >= 11 && d.hour < 14 },
  { n: 21, t: "晚上好～睡前來一集輕鬆的 🌛", need: (c, d) => d.hour >= 18 || d.hour < 2 },
  { n: 23, t: "週末愉快！慢慢聽，不趕時間 🧺", need: (c, d) => d.dow === 0 || d.dow === 6 },
  { n: 24, t: "星期五了，給自己一集當小獎勵 🍰", need: (c, d) => d.dow === 5 },
];
const TITLE = "Podcast 闖關島";
const REPEAT_DAYS = 7; // 同一句至少隔 7 次才會再出現
const STALE_DAYS = 30; // 30 天沒打開 App，就不再提醒（訂閱刪除）

export function pickLine(ctx, d, recent = [], rnd = Math.random) {
  const ok = LINES.filter((l) => !l.need || l.need(ctx, d));
  let pool = ok.filter((l) => !recent.includes(l.n));
  if (!pool.length) pool = ok;
  // 有帶玩家資料的句子權重加倍，比較有「是寫給我的」感覺
  const w = pool.map((l) => (l.need ? 2 : 1));
  let r = rnd() * w.reduce((a, b) => a + b, 0);
  let i = 0;
  for (; i < pool.length - 1; i++) { r -= w[i]; if (r < 0) break; }
  const l = pool[i];
  const text = l.t.replace(/\{(\w+)\}/g, (_, k) => String(ctx[k] ?? ""));
  return { n: l.n, text };
}

/* ---------- 時區 ---------- */
export function localNow(tz, now = new Date()) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(now);
  } catch (e) { return null; }
  const g = (t) => parts.find((p) => p.type === t)?.value;
  const date = `${g("year")}-${g("month")}-${g("day")}`;
  const hour = +g("hour") % 24, minute = +g("minute");
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday"));
  const y = new Date(date + "T12:00:00Z"); y.setUTCDate(y.getUTCDate() - 1);
  return { date, yesterday: y.toISOString().slice(0, 10), hour, minute, dow };
}

/* ---------- base64url ---------- */
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
const enc = new TextEncoder();
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

/* ---------- VAPID（RFC 8292） ---------- */
export async function vapidHeader(endpoint, pub, priv, subject) {
  const P = unb64u(pub);
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: priv, x: b64u(P.slice(1, 33)), y: b64u(P.slice(33, 65)), ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${pub}`;
}

/* ---------- 內容加密（RFC 8291 + RFC 8188 aes128gcm） ---------- */
async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bytes * 8));
}
export async function encryptPayload(p256dh, auth, text) {
  const ua = unb64u(p256dh), secret = unb64u(auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(secret, shared, cat(enc.encode("WebPush: info\0"), ua, as), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, cat(enc.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // record size 4096
  return cat(salt, rs, new Uint8Array([as.length]), as, ct);
}

export async function sendPush(env, row, payload, ttl = 2 * 3600, topic = "daily-island") {
  const body = await encryptPayload(row.p256dh, row.auth, JSON.stringify(payload));
  return fetch(row.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidHeader(row.endpoint, (await vapidKeys(env)).pub, (await vapidKeys(env)).d, "https://podcast-island.pages.dev/"),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(ttl),
      Urgency: "normal",
      Topic: topic,
    },
    body,
  });
}

/* ---------- 每 15 分鐘的排程 ---------- */
const onLeave = (ctx, date) => (ctx.leaves || []).some(([a, b]) => date >= a && date <= b);
export function due(row, ctx, d, grp) {
  const start = row.hh * 60 + row.mm, cur = d.hour * 60 + d.minute;
  if (cur < start || cur >= start + 15) return false;
  if (row.done === d.date || (grp && grp.done.has(d.date))) return false; // 今天已經打卡
  if (row.last_sent === d.date || (grp && grp.sent.has(d.date))) return false; // 一天最多一則（同一個 Google 帳號的多台裝置合計）
  if (onLeave(ctx, d.date)) return false; // 請假日
  return true;
}

async function runCron(env, now = new Date()) {
  const { results } = await env.DB.prepare("SELECT * FROM subs").all();
  const groups = {};
  for (const r of results) if (r.grp) { const g = (groups[r.grp] ||= { done: new Set(), sent: new Set() }); g.done.add(r.done); g.sent.add(r.last_sent); }
  let sent = 0;
  for (const r of results) {
    if (now - r.updated > STALE_DAYS * 864e5) { await env.DB.prepare("DELETE FROM subs WHERE id=?").bind(r.id).run(); continue; }
    const d = localNow(r.tz, now);
    if (!d) continue;
    let ctx = {}; try { ctx = JSON.parse(r.ctx || "{}"); } catch (e) {}
    const g = r.grp ? groups[r.grp] : null;
    if (!due(r, ctx, d, g)) continue;
    let recent = []; try { recent = JSON.parse(r.recent || "[]"); } catch (e) {}
    const line = pickLine(ctx, d, recent);
    let res;
    try { res = await sendPush(env, r, { title: TITLE, body: line.text, url: "./#home" }); } catch (e) { console.log("push error", e); continue; }
    if (res.status === 404 || res.status === 410) { await env.DB.prepare("DELETE FROM subs WHERE id=?").bind(r.id).run(); continue; }
    if (!res.ok) { console.log("push failed", res.status, await res.text()); continue; }
    recent = [line.n, ...recent].slice(0, REPEAT_DAYS);
    await env.DB.prepare("UPDATE subs SET last_sent=?, recent=? WHERE id=?").bind(d.date, JSON.stringify(recent), r.id).run();
    if (g) g.sent.add(d.date);
    sent++;
  }
  return sent;
}

/* ---------- API ---------- */
const ORIGIN_OK = /^https:\/\/([a-z0-9-]+\.)?podcast-island\.pages\.dev$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const cors = (req) => {
  const o = req.headers.get("Origin") || "";
  return { "Access-Control-Allow-Origin": ORIGIN_OK.test(o) ? o : "https://podcast-island.pages.dev", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400", Vary: "Origin" };
};
const json = (req, obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...cors(req) } });
const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
const day = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

function cleanCtx(c = {}) {
  return {
    nick: str(c.nick, 24).trim(),
    animal: str(c.animal, 12),
    show: str(c.show, 60),
    showDate: day(c.showDate),
    newShow: str(c.newShow, 60),
    partShow: str(c.partShow, 60),
    next: Number.isInteger(c.next) && c.next > 1 && c.next <= 20 ? c.next : 0,
    near: !!c.near,
    leaves: Array.isArray(c.leaves) ? c.leaves.slice(0, 20).map((x) => [day(x && x[0]), day(x && x[1])]).filter(([a, b]) => a && b) : [],
  };
}

async function api(req, env, path) {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (path === "/key") return json(req, { key: (await vapidKeys(env)).pub });
  if (req.method !== "POST") return json(req, { ok: true, service: "podcast-island-push" });
  const o = req.headers.get("Origin") || "";
  if (!ORIGIN_OK.test(o)) return json(req, { error: "origin" }, 403);
  let b; try { b = await req.json(); } catch (e) { return json(req, { error: "json" }, 400); }
  const id = str(b.id, 40);
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(id)) return json(req, { error: "id" }, 400);
  const now = Date.now();

  if (path === "/off") {
    await env.DB.prepare("DELETE FROM subs WHERE id=?").bind(id).run();
    return json(req, { ok: true });
  }

  if (path === "/sub") {
    const s = b.sub || {};
    const endpoint = str(s.endpoint, 1000), p256dh = str(s.keys && s.keys.p256dh, 200), auth = str(s.keys && s.keys.auth, 100);
    if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return json(req, { error: "sub" }, 400);
    const hh = Math.max(0, Math.min(23, b.hh | 0)), mm = [0, 15, 30, 45].includes(b.mm | 0) ? b.mm | 0 : 0;
    const tz = str(b.tz, 64) || "Asia/Taipei";
    if (!localNow(tz)) return json(req, { error: "tz" }, 400);
    const ctx = JSON.stringify(cleanCtx(b.ctx)), grp = str(b.grp, 128) || null, done = day(b.done);
    await env.DB.prepare(
      `INSERT INTO subs (id, endpoint, p256dh, auth, hh, mm, tz, ctx, grp, done, updated) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
       ON CONFLICT(id) DO UPDATE SET endpoint=?2, p256dh=?3, auth=?4, hh=?5, mm=?6, tz=?7, ctx=?8, grp=?9, done=?10, updated=?11`
    ).bind(id, endpoint, p256dh, auth, hh, mm, tz, ctx, grp, done, now).run();
    return json(req, { ok: true });
  }

  if (path === "/test") {
    const r = await env.DB.prepare("SELECT * FROM subs WHERE id=?").bind(id).first();
    if (!r) return json(req, { error: "nosub" }, 404);
    if (now - (r.last_test || 0) < 20000) return json(req, { error: "slow" }, 429);
    await env.DB.prepare("UPDATE subs SET last_test=? WHERE id=?").bind(now, id).run();
    let ctx = {}; try { ctx = JSON.parse(r.ctx || "{}"); } catch (e) {}
    const line = pickLine(ctx, localNow(r.tz) || localNow("Asia/Taipei"));
    const res = await sendPush(env, r, { title: TITLE, body: line.text, url: "./#home" }, 600);
    if (res.status === 404 || res.status === 410) { await env.DB.prepare("DELETE FROM subs WHERE id=?").bind(id).run(); return json(req, { error: "gone" }, 410); }
    return json(req, { ok: res.ok, status: res.status }, res.ok ? 200 : 502);
  }
  return json(req, { error: "path" }, 404);
}

/* ---------- 匿名使用統計（/api/stat/*）：算有多少裝置來過、安裝、每天有在用，給網站管理者的儀表板看 ----------
   每台裝置一組隨機代碼（存在瀏覽器裡），一天最多記一筆；不存 IP、不存瀏覽器字串、不存任何收聽或答題內容。
   儀表板 /api/stat/dash 只有管理者能看：要帶 Firebase 登入憑證，而且信箱要等於 Worker 密鑰 ADMIN_EMAIL（在 Cloudflare 後台設定，不放進 repo）。 */
const PROD = "https://podcast-island.pages.dev";
const FB_PROJECT = "podcast-island";
const KEEP_DAYS = 400; // 每日紀錄保留天數
let ST_READY = false;
async function statTables(env) {
  if (ST_READY) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS st_dev (id TEXT PRIMARY KEY, first TEXT NOT NULL, last TEXT NOT NULL, plat TEXT NOT NULL DEFAULT '', game INTEGER NOT NULL DEFAULT 0, app INTEGER NOT NULL DEFAULT 0, app_first TEXT NOT NULL DEFAULT '', inst TEXT NOT NULL DEFAULT '', g TEXT NOT NULL DEFAULT '', q INTEGER NOT NULL DEFAULT 0, c INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS st_day (day TEXT NOT NULL, id TEXT NOT NULL, game INTEGER NOT NULL DEFAULT 0, app INTEGER NOT NULL DEFAULT 0, q INTEGER NOT NULL DEFAULT 0, c INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, id))"),
  ]);
  ST_READY = true;
}
const PLATS = ["android", "ios", "windows", "mac", "linux", "other"];
const cnt = (v) => (Number.isInteger(v) && v > 0 ? Math.min(v, 50) : 0);
const taipeiDay = (now = new Date()) => localNow("Asia/Taipei", now).date;
const dayAdd = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

async function statPing(req, env) {
  const o = req.headers.get("Origin") || "";
  if (!ORIGIN_OK.test(o)) return json(req, { error: "origin" }, 403);
  let b; try { b = await req.json(); } catch (e) { return json(req, { error: "json" }, 400); }
  const id = str(b.id, 40);
  if (!/^[a-f0-9]{32}$/.test(id)) return json(req, { error: "id" }, 400);
  if (o !== PROD) return json(req, { ok: true, skip: true }); // 預覽網址和本機測試不計入
  await statTables(env);
  const d = taipeiDay();
  const game = b.pg === "intro" ? 0 : 1, app = game && b.app ? 1 : 0, inst = game && b.inst ? 1 : 0;
  const plat = PLATS.includes(b.plat) ? b.plat : "other";
  const g = /^[a-f0-9]{32}$/.test(b.g || "") ? b.g : "";
  const q = game ? cnt(b.q) : 0, c = game ? cnt(b.c) : 0;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO st_dev (id, first, last, plat, game, app, app_first, inst, g, q, c)
       VALUES (?1, ?2, ?2, ?3, ?4, ?5, CASE WHEN ?5=1 THEN ?2 ELSE '' END, CASE WHEN ?6=1 THEN ?2 ELSE '' END, ?7, ?8, ?9)
       ON CONFLICT(id) DO UPDATE SET last=?2, plat=?3, game=MAX(game,?4), app=MAX(app,?5),
         app_first=CASE WHEN app_first='' AND ?5=1 THEN ?2 ELSE app_first END,
         inst=CASE WHEN inst='' AND ?6=1 THEN ?2 ELSE inst END,
         g=CASE WHEN ?7!='' THEN ?7 ELSE g END, q=q+?8, c=c+?9`
    ).bind(id, d, plat, game, app, inst, g, q, c),
    env.DB.prepare(
      `INSERT INTO st_day (day, id, game, app, q, c) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(day, id) DO UPDATE SET game=MAX(game,?3), app=MAX(app,?4), q=q+?5, c=c+?6`
    ).bind(d, id, game, app, q, c),
  ]);
  return json(req, { ok: true });
}

/* Firebase 登入憑證（ID token）驗證：RS256，公鑰來自 Google；只用 WebCrypto */
let JWKS = null, JWKS_AT = 0;
async function fbKeys() {
  if (JWKS && Date.now() - JWKS_AT < 3600e3) return JWKS;
  const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  if (!r.ok) throw new Error("jwks");
  JWKS = (await r.json()).keys || []; JWKS_AT = Date.now();
  return JWKS;
}
export async function verifyIdToken(token, keys, now = Date.now(), project = FB_PROJECT) {
  const p = String(token || "").split(".");
  if (p.length !== 3) return null;
  let head, body;
  try { head = JSON.parse(new TextDecoder().decode(unb64u(p[0]))); body = JSON.parse(new TextDecoder().decode(unb64u(p[1]))); } catch (e) { return null; }
  if (head.alg !== "RS256") return null;
  const jwk = keys.find((k) => k.kid === head.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64u(p[2]), enc.encode(p[0] + "." + p[1]));
  if (!ok) return null;
  const t = Math.floor(now / 1000);
  if (body.aud !== project || body.iss !== "https://securetoken.google.com/" + project) return null;
  if (!(body.exp > t) || !(body.iat <= t + 300) || !body.sub) return null;
  return body;
}
async function isAdmin(req, env) {
  const admins = String(env.ADMIN_EMAIL || "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
  if (!admins.length) return "noadmin";
  const m = /^Bearer (.+)$/.exec(req.headers.get("Authorization") || "");
  if (!m) return "auth";
  let c = null; try { c = await verifyIdToken(m[1], await fbKeys()); } catch (e) { return "auth"; }
  if (!c || c.email_verified !== true || !admins.includes(String(c.email || "").toLowerCase())) return "auth";
  return "";
}

export async function statDash(env, me, today = taipeiDay()) {
  await statTables(env);
  const ex = /^[a-f0-9]{32}$/.test(me || "") ? me : "";
  // 排除管理者自己：同一個 Google 帳號（雜湊代碼）登入過的裝置都不算
  const DEV = ex ? "st_dev WHERE g != ?1" : "st_dev WHERE ?1 = ?1";
  const DAY = ex ? "st_day WHERE id NOT IN (SELECT id FROM st_dev WHERE g = ?1)" : "st_day WHERE ?1 = ?1";
  const one = (sql, ...a) => env.DB.prepare(sql).bind(ex, ...a).first();
  const all = async (sql, ...a) => (await env.DB.prepare(sql).bind(ex, ...a).all()).results;
  const d7 = dayAdd(today, -6), d30 = dayAdd(today, -29), p7 = dayAdd(today, -13);
  const tot = await one(`SELECT COUNT(*) visitors, COALESCE(SUM(game),0) players, COALESCE(SUM(CASE WHEN app=1 OR inst!='' THEN 1 ELSE 0 END),0) installs,
    COALESCE(SUM(CASE WHEN g!='' THEN 1 ELSE 0 END),0) linked, COUNT(DISTINCT CASE WHEN g!='' THEN g END) accounts, COALESCE(SUM(q),0) quizzes, COALESCE(SUM(c),0) checkins FROM ${DEV}`);
  const act = await one(`SELECT COUNT(DISTINCT CASE WHEN day=?2 THEN id END) d1, COUNT(DISTINCT CASE WHEN day>=?3 THEN id END) d7, COUNT(DISTINCT id) d30,
    COUNT(DISTINCT CASE WHEN day>=?3 AND app=1 THEN id END) app7, COUNT(DISTINCT CASE WHEN day<?3 AND day>=?5 THEN id END) prev7 FROM ${DAY} AND game=1 AND day>=?4`, today, d7, d30, p7);
  const back = await one(`SELECT COUNT(*) n FROM (SELECT id FROM ${DAY} AND game=1 GROUP BY id HAVING COUNT(*)>=2)`);
  const series = await all(`SELECT day, COUNT(*) visitors, SUM(game) active, SUM(app) app, SUM(q) q, SUM(c) c FROM ${DAY} AND day>=?2 GROUP BY day ORDER BY day`, d30);
  const fresh = await all(`SELECT first day, COUNT(*) n FROM ${DEV} AND first>=?2 GROUP BY first`, d30);
  const inst = await all(`SELECT CASE WHEN app_first!='' AND (inst='' OR app_first<inst) THEN app_first ELSE inst END day, COUNT(*) n FROM ${DEV} AND (app=1 OR inst!='') GROUP BY 1 HAVING day>=?2`, d30);
  const plats = await all(`SELECT plat, COUNT(*) n, SUM(CASE WHEN app=1 OR inst!='' THEN 1 ELSE 0 END) installs FROM ${DEV} AND game=1 GROUP BY plat ORDER BY n DESC`);
  const subs = ex ? await env.DB.prepare("SELECT COUNT(*) n FROM subs WHERE grp IS NULL OR grp != ?").bind(ex).first() : await env.DB.prepare("SELECT COUNT(*) n FROM subs").first();
  const since = await env.DB.prepare("SELECT MIN(first) d FROM st_dev").first();
  return { today, since: (since && since.d) || today, excluded: !!ex, tot, act, back: back.n, subs: subs.n, series, fresh, inst, plats };
}

async function statApi(req, env, path) {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method" }, 405);
  if (path === "/ping") return statPing(req, env);
  if (path === "/dash") {
    const why = await isAdmin(req, env);
    if (why) return json(req, { error: why }, why === "noadmin" ? 503 : 401);
    let b = {}; try { b = await req.json(); } catch (e) {}
    const out = await statDash(env, b.ex ? str(b.me, 40) : "");
    return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req) } });
  }
  return json(req, { error: "path" }, 404);
}

/* ---------- 島友訊息通知（/api/push/dm-*）----------
   收件人：開啟「新訊息通知」時，帶 Firebase 登入憑證登記這台裝置的推播訂閱（dm_subs：裝置代碼、帳號 uid、推播位址）。
   寄件人：訊息寫進 Firestore 之後呼叫 /dm。Worker 不相信呼叫的人說的任何內容，而是拿寄件人自己的登入憑證去 Firestore 讀那一筆對話摘要：
   讀得到、寄件人是他、而且是剛剛寫的，才發通知（Firestore 規則只讓互為島友、沒被封鎖的人寫得進去，所以被封鎖或不是島友的人觸發不了）。
   通知不含訊息內容，只說「誰傳了訊息／貼圖／推薦了一集／想加你為島友」。同一段對話 15 秒內只發一則。 */
const UID_RE = /^[A-Za-z0-9]{20,40}$/;
const DM_FRESH = 3 * 60e3, DM_GAP = 15e3, RQ_GAP = 12 * 3600e3, DM_STALE_DAYS = 60;
const DM_BODY = { t: "傳了訊息給你 💬", s: "送你一張打氣貼圖 🐾", e: "推薦了一集給你 🎧", p: "傳了一張照片給你 📷", rq: "想加你為島友 🤝" };
let DM_READY = false;
async function dmTables(env) {
  if (DM_READY) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS dm_subs (id TEXT PRIMARY KEY, uid TEXT NOT NULL, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, updated INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS dm_subs_uid ON dm_subs(uid)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS dm_last (k TEXT PRIMARY KEY, at INTEGER NOT NULL)"),
  ]);
  DM_READY = true;
}
async function whoami(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.get("Authorization") || "");
  if (!m) return null;
  try { const c = await verifyIdToken(m[1], await fbKeys()); return c ? { uid: c.sub, token: m[1] } : null; } catch (e) { return null; }
}
const FS = `https://firestore.googleapis.com/v1/projects/${FB_PROJECT}/databases/(default)/documents/`;
async function fsGet(path, token, f = fetch) {
  const r = await f(FS + path, { headers: { Authorization: "Bearer " + token } });
  if (!r.ok) return null;
  const j = await r.json(), o = {};
  for (const [k, v] of Object.entries(j.fields || {})) o[k] = v.stringValue ?? (v.integerValue != null ? Number(v.integerValue) : v.timestampValue ? Date.parse(v.timestampValue) : null);
  return o;
}
const topicOf = async (s) => b64u(await crypto.subtle.digest("SHA-256", enc.encode(s))).slice(0, 30);
/* 回傳 {title, body, tag, url}，或說明為什麼不發的字串 */
export async function dmCheck(from, token, b, now = Date.now(), get = fsGet) {
  const to = str(b.to, 40);
  if (!UID_RE.test(to) || to === from) return "to";
  if (b.rq) {
    const r = await get(`pub/${to}/rq/${from}`, token);
    if (!r) return "norq";
    return { kind: "rq", to, title: str(r.n, 24) || "島友", body: DM_BODY.rq, tag: "rq-" + from, url: "./#friends" };
  }
  const cid = [from, to].sort().join("_");
  const m = await get(`dm/${cid}`, token);
  if (!m || m.from !== from || !DM_BODY[m.k]) return "nomsg";
  if (!(m.at > now - DM_FRESH && m.at < now + 60e3)) return "old";
  const me = await get(`pub/${from}`, token);
  return { kind: m.k, to, title: str(me && me.n, 24) || "島友", body: DM_BODY[m.k], tag: "dm-" + from, url: "./?dm=" + from + "#friends" };
}
async function dmApi(req, env, path) {
  const o = req.headers.get("Origin") || "";
  if (!ORIGIN_OK.test(o)) return json(req, { error: "origin" }, 403);
  let b; try { b = await req.json(); } catch (e) { return json(req, { error: "json" }, 400); }
  await dmTables(env);
  const now = Date.now();
  if (path === "/dm-off") {
    const id = str(b.id, 40);
    if (!/^[a-f0-9]{32}$/.test(id)) return json(req, { error: "id" }, 400);
    await env.DB.prepare("DELETE FROM dm_subs WHERE id=?").bind(id).run();
    return json(req, { ok: true });
  }
  const who = await whoami(req);
  if (!who) return json(req, { error: "auth" }, 401);
  if (path === "/dm-sub") {
    const id = str(b.id, 40), s = b.sub || {};
    if (!/^[a-f0-9]{32}$/.test(id)) return json(req, { error: "id" }, 400);
    const endpoint = str(s.endpoint, 1000), p256dh = str(s.keys && s.keys.p256dh, 200), auth = str(s.keys && s.keys.auth, 100);
    if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return json(req, { error: "sub" }, 400);
    await env.DB.prepare(`INSERT INTO dm_subs (id, uid, endpoint, p256dh, auth, updated) VALUES (?1,?2,?3,?4,?5,?6)
      ON CONFLICT(id) DO UPDATE SET uid=?2, endpoint=?3, p256dh=?4, auth=?5, updated=?6`).bind(id, who.uid, endpoint, p256dh, auth, now).run();
    // 同一個帳號最多留 8 台裝置（留最近用的）
    await env.DB.prepare("DELETE FROM dm_subs WHERE uid=?1 AND id NOT IN (SELECT id FROM dm_subs WHERE uid=?1 ORDER BY updated DESC LIMIT 8)").bind(who.uid).run();
    return json(req, { ok: true });
  }
  if (path === "/dm") {
    const n = await dmCheck(who.uid, who.token, b, now);
    if (typeof n === "string") return json(req, { ok: false, skip: n });
    const key = n.tag + ">" + n.to, gap = n.kind === "rq" ? RQ_GAP : DM_GAP;
    const last = await env.DB.prepare("SELECT at FROM dm_last WHERE k=?").bind(key).first();
    if (last && now - last.at < gap) return json(req, { ok: true, skip: "gap" });
    await env.DB.prepare("INSERT INTO dm_last (k, at) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET at=?2").bind(key, now).run();
    const { results } = await env.DB.prepare("SELECT * FROM dm_subs WHERE uid=?").bind(n.to).all();
    const topic = await topicOf(key);
    let sent = 0;
    for (const r of results) {
      let res; try { res = await sendPush(env, r, { title: n.title, body: n.body, url: n.url, tag: n.tag }, 24 * 3600, topic); } catch (e) { continue; }
      if (res.status === 404 || res.status === 410) await env.DB.prepare("DELETE FROM dm_subs WHERE id=?").bind(r.id).run();
      else if (res.ok) sent++;
    }
    return json(req, { ok: true, sent });
  }
  return json(req, { error: "path" }, 404);
}

export default {
  async fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (req.method === "POST" && /^\/api\/push\/dm(-sub|-off)?\/?$/.test(p)) return dmApi(req, env, p.replace(/^\/api\/push/, "").replace(/\/+$/, ""));
    if (p.startsWith("/api/stat")) return statApi(req, env, p.replace(/^\/api\/stat/, "").replace(/\/+$/, "") || "/");
    const path = p.replace(/^\/api\/push/, "").replace(/\/+$/, "") || "/";
    return api(req, env, path);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCron(env, new Date(event.scheduledTime)).then((n) => console.log("sent", n)));
    // 每天一次：刪掉超過 400 天的每日使用紀錄
    const t = new Date(event.scheduledTime);
    if (t.getUTCHours() === 19 && t.getUTCMinutes() < 15) ctx.waitUntil(dmTables(env).then(() => env.DB.batch([env.DB.prepare("DELETE FROM dm_subs WHERE updated < ?").bind(+t - DM_STALE_DAYS * 864e5), env.DB.prepare("DELETE FROM dm_last WHERE at < ?").bind(+t - 2 * 864e5)])).catch((e) => console.log("dm purge", e)));
    if (t.getUTCHours() === 19 && t.getUTCMinutes() < 15) ctx.waitUntil(statTables(env).then(() => env.DB.prepare("DELETE FROM st_day WHERE day < ?").bind(dayAdd(taipeiDay(t), -KEEP_DAYS)).run()).catch((e) => console.log("stat purge", e)));
  },
};
