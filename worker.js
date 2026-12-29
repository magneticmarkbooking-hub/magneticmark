// magneticmark-page: strona statyczna (assets) + wysylka maili przez Resend pod /api/send-email
// + panele statystyk za haslem (/allstats/ i /<wydanie>/stats/).
// Wczesniej wysylka byla osobnym workerem email-sender-magneticmark, przeniesiona tutaj (2026-10-26).
//
// Sekrety workera (wrangler secret put <NAZWA> --name magneticmark-page):
//   RESEND_API_KEY        wysylka maili z mailsend.html
//   STATS_PASSWORD        haslo do paneli statystyk; zmiana hasla wylogowuje wszystkie urzadzenia
//   SUPABASE_SERVICE_KEY  klucz serwisowy Supabase (sb_secret_... albo stary service_role),
//                         panele czytaja baze tylko przez /api/sb, klucz anon nie ma prawa odczytu

import { serveHomepage } from "./homepage.js";

const SITE_ORIGINS = ["https://magneticmarkdj.com", "https://www.magneticmarkdj.com"];
const SUPABASE_URL = "https://igtyglcyithqpvgimgif.supabase.co";

const STATS_COOKIE = "mm_stats";
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const DEFAULT_STATS_PATH = "/allstats/";
// /allstats, /allstats/..., /<wydanie>/stats, /<wydanie>/stats/...
const PROTECTED_PATH = /^\/(allstats|[^/]+\/stats)(\/|$)/i;
// adsets.js (nazwy ad setow) czyta wtyczka MagneticMark-S4A bez logowania, zostaje publiczny
const PUBLIC_IN_PROTECTED = /^\/[^/]+\/stats\/adsets\.js$/i;

// Proxy do Supabase REST dla paneli: tylko te tabele i metody.
const PROXY_PREFIX = "/api/sb/rest/v1/";
const PROXY_RULES = {
  release_events: ["GET"],
  email_signups: ["GET"],
  site_events: ["GET"],
  release_manual_stats: ["GET", "POST"],
  // automat dnia 1 (funkcja Supabase ad-guard, 2026-12-04): panel czyta stan ad setow i dziennik,
  // przelacznik wstawia polecenie; klucz obcy w bazie pozwala wskazac tylko ad set pilnowanej kampanii
  ad_guard_campaigns: ["GET"],
  ad_guard_adsets: ["GET"],
  ad_guard_log: ["GET"],
  ad_guard_commands: ["POST"],
  ad_guard_switch: ["GET", "POST"],
  // przelacznik calej kampanii (2026-12-20): klucz obcy pozwala wskazac tylko pilnowana kampanie,
  // GET do odczytu wyniku polecenia (ok albo blad z Mety)
  ad_guard_campaign_commands: ["GET", "POST"],
  // dane Spotify for Artists (funkcja s4a-sync, 2026-12-04), tylko odczyt
  s4a_tracks: ["GET"],
  s4a_daily: ["GET"],
  s4a_totals: ["GET"],
  s4a_sync_log: ["GET"],
  // zwrot z wydan i zrodla streamow (2026-12-04), tylko odczyt
  s4a_sources: ["GET"],
  s4a_countries: ["GET"],
  v_streams_daily: ["GET"],
  v_spend_daily: ["GET"],
  v_release_payback: ["GET"],
  v_song_payback: ["GET"],
  v_dk_song_month: ["GET"],
  v_dk_postings: ["GET"],
  // wplywy YouTube w podziale na Content ID i YouTube Music (2026-12-23)
  v_dk_yt_month: ["GET"],
  distrokid_imports: ["GET"],
  distrokid_sync_log: ["GET"],
  meta_spend_daily: ["GET"],
  // wydatek reklamy na dzien, kalendarz w panelu wydania (funkcja ad-daily-sync, 2026-12-29)
  ad_spend_daily: ["GET"],
  // propozycje wylaczenia reklam (2026-12-29): zapis decyzji Marka i odczyt, co dzis zostawil
  ad_proposals: ["GET", "POST"],
  // plan budzetu kampanii: kwota i liczba dni (2026-12-29), nic nie zmienia w Mecie
  ad_budget_plan: ["GET", "POST"],
  // dziennik przebiegow meta-spend-sync (2026-12-10): kiedy Meta byla ostatnio sprawdzona
  meta_sync_log: ["GET"],
  yt_channel_daily: ["GET"],
  v_yt_song_daily: ["GET"],
  yt_sync_log: ["GET"],
  // rubryka Tax w allstats (2026-12-05): wyplaty (dzien wplywu do poprawienia) i pola z PIT-11
  distrokid_withdrawals: ["GET", "POST"],
  tax_inputs: ["GET", "POST"],
};
const PROXY_REQUEST_HEADERS = ["content-type", "range", "range-unit"];
const PROXY_RESPONSE_HEADERS = ["content-type", "content-range"];
// zapisy z paneli: upsert recznych statystyk w All Stats i polecenia przelacznika ad setow
const PROXY_UPSERT_PREFER = "resolution=merge-duplicates,return=minimal";
// odczyt z paneli: liczba wierszy w Content-Range, nic wiecej z Prefer nie przechodzi
const PROXY_COUNT_PREFER = "count=exact";

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

// ---------- wysylka maili ----------

async function sendEmail(request, env) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, 405);
  }
  // tylko formularz z wlasnej strony (mailsend.html), bez CORS dla obcych domen
  const origin = request.headers.get("Origin");
  if (origin && !SITE_ORIGINS.includes(origin)) {
    return json({ success: false, error: "Forbidden" }, 403);
  }
  if (!env.RESEND_API_KEY) {
    return json({ success: false, error: "Brak sekretu RESEND_API_KEY na workerze" }, 500);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ success: false, error: "Niepoprawny JSON" }, 400);
  }
  const { to, subject, body, footer } = payload;
  if (!to || !subject || !body) {
    return json({ success: false, error: "Brak pola to, subject albo body" }, 400);
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "Management <management@magneticmarkdj.com>",
      to,
      subject,
      text: body,
      html: footer,
      bcc: "management@magneticmarkdj.com",
    }),
  });
  const data = await res.json();
  return json({ success: res.ok, data, error: res.ok ? undefined : data?.message }, res.ok ? 200 : 500);
}

// ---------- sesja paneli statystyk ----------

const encoder = new TextEncoder();

function toBase64Url(buffer) {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

// Klucz podpisu z hasla i klucza serwisowego: zmiana STATS_PASSWORD uniewaznia wszystkie ciasteczka,
// a samo ciasteczko nie pozwala zgadywac hasla offline (bez klucza serwisowego, ktory zna tylko worker).
function sessionKey(env) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(`mm-stats-session-v2:${env.SUPABASE_SERVICE_KEY}:${env.STATS_PASSWORD}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function hasLoginSecrets(env) {
  return Boolean(env.STATS_PASSWORD && env.SUPABASE_SERVICE_KEY);
}

async function createSessionCookie(env) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const key = await sessionKey(env);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(String(expires)));
  const value = `${expires}.${toBase64Url(signature)}`;
  return `${STATS_COOKIE}=${value}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

function clearSessionCookie() {
  return `${STATS_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === name) return rest.join("=");
  }
  return null;
}

async function hasValidSession(request, env) {
  if (!hasLoginSecrets(env)) return false;
  const value = readCookie(request, STATS_COOKIE);
  if (!value) return false;

  const match = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!match) return false;
  const expires = Number(match[1]);
  const now = Math.floor(Date.now() / 1000);
  if (expires <= now || expires > now + SESSION_SECONDS + 60) return false;

  try {
    const key = await sessionKey(env);
    return await crypto.subtle.verify("HMAC", key, fromBase64Url(match[2]), encoder.encode(match[1]));
  } catch {
    return false;
  }
}

async function passwordMatches(candidate, expected) {
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

function isSameOrigin(request, url) {
  return request.headers.get("Origin") === url.origin;
}

// Po zalogowaniu wracamy tylko na strone panelu w tej samej domenie, nigdy na obcy adres.
// Parsujemy jak przegladarka (URL usuwa tabulatory i nowe linie), wiec "/\t/stats" nie da "//stats".
function safeNextPath(next, url) {
  if (typeof next !== "string" || !next.startsWith("/")) return DEFAULT_STATS_PATH;
  let target;
  try {
    target = new URL(next, url.origin);
  } catch {
    return DEFAULT_STATS_PATH;
  }
  if (target.origin !== url.origin || !PROTECTED_PATH.test(target.pathname)) return DEFAULT_STATS_PATH;
  return target.pathname + target.search;
}

// Limit prob na adres IP; dla IPv6 na cala siec /64, bo jedno lacze ma ich miliardy.
function rateLimitKey(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

function loginPage(nextPath, errorText, status = 401) {
  const error = errorText ? `<p class="error" role="alert">${escapeHtml(errorText)}</p>` : "";
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow">
<title>Stats | MagneticMark</title>
<link rel="stylesheet" href="/fonts.css">
<style>
  :root { --bg1:#0a0015; --bg2:#1a0035; --accent:#7b2fff; --accent2:#0088ff; --text:#e0d8ff; --gray:#aaaacc; --err:#ff6b8a; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; padding:16px;
         background: linear-gradient(180deg, var(--bg1) 0%, var(--bg2) 50%, #000820 100%);
         color: var(--text); font-family: 'Barlow', sans-serif; }
  form { width:100%; max-width:360px; padding:32px 28px; border-radius:18px;
         background: rgba(255,255,255,0.04); border:1px solid rgba(123,47,255,0.25);
         box-shadow: 0 20px 60px rgba(102,0,255,0.18); }
  .eyebrow { font-family:'Barlow Condensed', sans-serif; font-weight:700; letter-spacing:0.2em;
             font-size:13px; color: var(--accent2); }
  h1 { font-family:'Barlow Condensed', sans-serif; font-weight:900; font-size:40px; margin:4px 0 24px; color:#fff; }
  label { display:block; font-size:14px; color: var(--gray); margin-bottom:8px; }
  input { width:100%; padding:14px 16px; border-radius:10px; border:1px solid rgba(123,47,255,0.4);
          background: rgba(0,0,0,0.35); color:#fff; font-size:16px; font-family:inherit; }
  input:focus { outline:none; border-color: var(--accent2); box-shadow:0 0 0 3px rgba(0,136,255,0.25); }
  button { width:100%; margin-top:16px; padding:14px; border:0; border-radius:10px; cursor:pointer;
           background: linear-gradient(135deg, #6600ff, #0055ff); color:#fff; font-size:16px;
           font-family:'Barlow Condensed', sans-serif; font-weight:700; letter-spacing:0.08em; }
  button:hover { filter: brightness(1.12); }
  button:active { transform: translateY(1px); }
  .error { color: var(--err); font-size:14px; margin:0 0 14px; }
</style>
</head>
<body>
<form method="POST" action="/api/stats-login">
  <span class="eyebrow">STATS</span>
  <h1>MagneticMark</h1>
  ${error}
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
  <input type="hidden" name="next" value="${escapeHtml(nextPath)}">
  <button type="submit">ENTER</button>
</form>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", ...NO_STORE },
  });
}

async function handleLogin(request, env, url) {
  if (request.method !== "POST") {
    return Response.redirect(new URL(DEFAULT_STATS_PATH, url).toString(), 303);
  }
  if (!isSameOrigin(request, url)) {
    return json({ error: "Forbidden" }, 403);
  }
  if (!hasLoginSecrets(env)) {
    return loginPage(DEFAULT_STATS_PATH, "Login is not set up yet (missing STATS_PASSWORD or SUPABASE_SERVICE_KEY).", 500);
  }
  // Ochrona przed zgadywaniem hasla: binding LOGIN_LIMITER z wrangler.jsonc (5 prob na minute).
  // Bez bindingu logowanie jest zablokowane, zeby blad konfiguracji nie wylaczyl limitu po cichu.
  if (!env.LOGIN_LIMITER) {
    return loginPage(DEFAULT_STATS_PATH, "Login is not set up yet (missing LOGIN_LIMITER).", 500);
  }
  const { success } = await env.LOGIN_LIMITER.limit({ key: rateLimitKey(request) });
  if (!success) {
    return loginPage(DEFAULT_STATS_PATH, "Too many attempts. Wait a minute and try again.", 429);
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return loginPage(DEFAULT_STATS_PATH, "Something went wrong. Try again.", 400);
  }
  const password = String(form.get("password") || "");
  const nextPath = safeNextPath(String(form.get("next") || ""), url);

  if (!password || !(await passwordMatches(password, env.STATS_PASSWORD))) {
    return loginPage(nextPath, "Wrong password.");
  }

  return new Response(null, {
    status: 303,
    headers: {
      "Location": nextPath,
      "Set-Cookie": await createSessionCookie(env),
      ...NO_STORE,
    },
  });
}

// Wylogowanie tylko POST z wlasnej strony, zeby obca strona nie wylogowywala obrazkiem.
function handleLogout(request, url) {
  if (request.method !== "POST" || !isSameOrigin(request, url)) {
    return json({ error: "Forbidden" }, 403, NO_STORE);
  }
  return new Response(null, {
    status: 303,
    headers: { "Location": DEFAULT_STATS_PATH, "Set-Cookie": clearSessionCookie(), ...NO_STORE },
  });
}

// ---------- proxy Supabase dla paneli ----------

// Klucz serwisowy omija RLS, wiec przepuszczamy tylko proste zapytania paneli:
// bez osadzania innych tabel (nawiasy w select/order/or) i bez filtrow po tabelach powiazanych (kropka w nazwie).
function isSimpleQuery(searchParams) {
  for (const [key, value] of searchParams) {
    if (key.includes(".") || /[()]/.test(key) || /[()]/.test(value)) return false;
  }
  return true;
}

async function handleSupabaseProxy(request, env, url) {
  const table = url.pathname.slice(PROXY_PREFIX.length);
  const allowedMethods = Object.hasOwn(PROXY_RULES, table) ? PROXY_RULES[table] : null;
  if (!allowedMethods) {
    return json({ error: "Not found" }, 404, NO_STORE);
  }
  if (!allowedMethods.includes(request.method)) {
    return json({ error: "Method not allowed" }, 405, NO_STORE);
  }
  if (!(await hasValidSession(request, env))) {
    return json({ error: "Login required" }, 401, NO_STORE);
  }
  if (request.method !== "GET" && !isSameOrigin(request, url)) {
    return json({ error: "Forbidden" }, 403, NO_STORE);
  }
  if (!isSimpleQuery(url.searchParams)) {
    return json({ error: "Unsupported query" }, 400, NO_STORE);
  }

  const headers = new Headers();
  for (const name of PROXY_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (request.method === "POST") headers.set("Prefer", PROXY_UPSERT_PREFER);
  // panele pytaja o liczbe wierszy, zeby pobrac strony rownolegle (stats-api.js, sbFetchAll)
  if (request.method === "GET" && request.headers.get("prefer") === PROXY_COUNT_PREFER) {
    headers.set("Prefer", PROXY_COUNT_PREFER);
  }
  headers.set("apikey", env.SUPABASE_SERVICE_KEY);
  // stary klucz service_role to JWT i wymaga tez naglowka Authorization; nowy sb_secret_ wystarcza w apikey
  if (env.SUPABASE_SERVICE_KEY.startsWith("eyJ")) {
    headers.set("Authorization", `Bearer ${env.SUPABASE_SERVICE_KEY}`);
  }

  const upstream = await fetch(`${SUPABASE_URL}/rest/v1/${table}${url.search}`, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : await request.arrayBuffer(),
  });

  const responseHeaders = new Headers(NO_STORE);
  for (const name of PROXY_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

// ---------- reset statystyk wydania (Marek 2026-12-04: usuwa na stale) ----------

// Kasuje wszystkie zdarzenia jednego wydania z release_events. Maile i reczne statystyki zostaja.
// Tylko zalogowany panel z tej samej strony, slug z samych malych liter i cyfr, potwierdzenie slugiem.
async function handleStatsReset(request, env, url) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, NO_STORE);
  if (!(await hasValidSession(request, env))) return json({ error: "Login required" }, 401, NO_STORE);
  if (!isSameOrigin(request, url)) return json({ error: "Forbidden" }, 403, NO_STORE);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400, NO_STORE); }
  const slug = typeof body?.slug === "string" ? body.slug : "";
  if (!/^[a-z0-9]{2,60}$/.test(slug) || body.confirm !== slug) {
    return json({ error: "Bad slug or confirmation" }, 400, NO_STORE);
  }
  const headers = { apikey: env.SUPABASE_SERVICE_KEY, Prefer: "return=minimal,count=exact" };
  if (env.SUPABASE_SERVICE_KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${env.SUPABASE_SERVICE_KEY}`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/release_events?release_slug=eq.${slug}`, { method: "DELETE", headers });
  if (!res.ok) return json({ error: "Delete failed", status: res.status }, 502, NO_STORE);
  const range = res.headers.get("content-range") || "";
  const deleted = Number(range.split("/")[1]) || 0;
  return json({ ok: true, slug, deleted }, 200, NO_STORE);
}

// ---------- import wplywow DistroKid (allstats, 2026-12-04) ----------
// Przegladarka sumuje results.csv do wierszy (miesiac, dzien zaksiegowania, sklep, ISRC) i wysyla je tutaj.
// Zapis przez funkcje SQL distrokid_import (upsert, nowe ISRC do przypisania).
const DK_MAX_ROWS = 50000;
const DK_CHUNK = 5000;

function isDkRow(r) {
  return r && typeof r === "object" && /^\d{4}-\d{2}$/.test(r.sale_month) && /^\d{4}-\d{2}-\d{2}$/.test(r.inserted)
    && typeof r.store === "string" && r.store.length <= 80 && typeof r.isrc === "string" && r.isrc.length <= 20
    && Number.isFinite(Number(r.earnings));
}

async function handleDistrokidImport(request, env, url) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, NO_STORE);
  if (!(await hasValidSession(request, env))) return json({ error: "Login required" }, 401, NO_STORE);
  if (!isSameOrigin(request, url)) return json({ error: "Forbidden" }, 403, NO_STORE);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400, NO_STORE); }
  const rows = Array.isArray(body?.rows) ? body.rows : null;
  if (!rows || !rows.length || rows.length > DK_MAX_ROWS || !rows.every(isDkRow)) {
    return json({ error: "Bad rows" }, 400, NO_STORE);
  }
  const headers = { apikey: env.SUPABASE_SERVICE_KEY, "Content-Type": "application/json" };
  if (env.SUPABASE_SERVICE_KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${env.SUPABASE_SERVICE_KEY}`;
  let result = null;
  for (let i = 0; i < rows.length; i += DK_CHUNK) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/distrokid_import`, {
      method: "POST", headers, body: JSON.stringify({ rows: rows.slice(i, i + DK_CHUNK) }),
    });
    if (!res.ok) return json({ error: "Import failed", status: res.status }, 502, NO_STORE);
    result = await res.json();
  }
  return json({ ok: true, ...result, sent: rows.length }, 200, NO_STORE);
}

// ---------- przycisk Update data w allstats (2026-12-05) ----------
// Jeden krok synchronizacji na zapytanie, panel wywoluje kroki po kolei i pokazuje postep.
// Funkcje Supabase sa wdrozone bez JWT; worker dodaje tylko sprawdzenie sesji paneli.
const REFRESH_STEPS = {
  meta: ["meta-spend-sync", {}],
  s4a: ["s4a-sync", {}],
  catalog: ["s4a-sync", { catalog: true }],
  "dk-request": ["distrokid-sync", { action: "request" }],
  "dk-download": ["distrokid-sync", {}],
  youtube: ["youtube-sync", {}],
};

async function handleRefresh(request, env, url) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, NO_STORE);
  if (!(await hasValidSession(request, env))) return json({ error: "Login required" }, 401, NO_STORE);
  if (!isSameOrigin(request, url)) return json({ error: "Forbidden" }, 403, NO_STORE);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400, NO_STORE); }
  const step = Object.hasOwn(REFRESH_STEPS, body?.step) ? REFRESH_STEPS[body.step] : null;
  if (!step) return json({ error: "Unknown step" }, 400, NO_STORE);
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${step[0]}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(step[1]),
  });
  const out = await res.json().catch(() => ({ error: "Bad response " + res.status }));
  return json({ step: body.step, status: res.status, ...out }, 200, NO_STORE);
}

// ---------- link Spotify na stronie wydania (2026-12-05) ----------
// W dniu premiery funkcja s4a-sync (action release-link) zapisuje ID utworu w release_links.
// Dopoki w /<slug>/LINK_DO_WKLEJENIA.js jest zaslepka WKLEJ_TU_ID_UTWORU, worker podstawia tam to ID,
// bez wgrywania strony. Odpowiedz bez cache, wynik z bazy trzymany 60 s w cache workera.
const RELEASE_LINK_FILE = /^\/([a-z0-9]{2,60})\/LINK_DO_WKLEJENIA\.js$/;
const LINK_PLACEHOLDER = "WKLEJ_TU_ID_UTWORU";
const LINK_CACHE_SECONDS = 60;

async function releaseTrackId(env, slug) {
  const cacheKey = new Request(`https://release-link.cache/${slug}`);
  const cached = await caches.default.match(cacheKey);
  if (cached) return (await cached.text()) || null;
  const headers = { apikey: env.SUPABASE_SERVICE_KEY };
  if (env.SUPABASE_SERVICE_KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${env.SUPABASE_SERVICE_KEY}`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/release_links?slug=eq.${slug}&select=track_id`, { headers });
  const rows = res.ok ? await res.json() : [];
  const id = rows[0] && /^[A-Za-z0-9]{22}$/.test(rows[0].track_id) ? rows[0].track_id : "";
  await caches.default.put(cacheKey, new Response(id, { headers: { "Cache-Control": `max-age=${LINK_CACHE_SECONDS}` } }));
  return id || null;
}

async function serveReleaseLink(request, env, slug) {
  const asset = await env.ASSETS.fetch(request);
  if (!asset.ok) return asset;
  const text = await asset.text();
  const headers = new Headers(asset.headers);
  headers.set("Cache-Control", "no-store");
  headers.delete("ETag");
  headers.delete("Content-Length");
  if (!text.includes(LINK_PLACEHOLDER)) return new Response(text, { status: 200, headers });
  const id = await releaseTrackId(env, slug).catch(() => null);
  return new Response(id ? text.split(LINK_PLACEHOLDER).join(id) : text, { status: 200, headers });
}

// ---------- strony paneli ----------

function isProtectedPage(pathname) {
  return PROTECTED_PATH.test(pathname) && !PUBLIC_IN_PROTECTED.test(pathname);
}

async function serveProtectedPage(request, env, url) {
  if (!(await hasValidSession(request, env))) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Login required" }, 401, NO_STORE);
    }
    return loginPage(url.pathname + url.search, "");
  }
  const asset = await env.ASSETS.fetch(request);
  const response = new Response(asset.body, asset);
  for (const [name, value] of Object.entries(NO_STORE)) response.headers.set(name, value);
  return response;
}

function decodedPath(pathname) {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/send-email") return sendEmail(request, env);
    if (path === "/api/stats-login") return handleLogin(request, env, url);
    if (path === "/api/stats-logout") return handleLogout(request, url);
    if (path === "/api/stats-reset") return handleStatsReset(request, env, url);
    if (path === "/api/distrokid-import") return handleDistrokidImport(request, env, url);
    if (path === "/api/refresh") return handleRefresh(request, env, url);
    if (path.startsWith(PROXY_PREFIX)) return handleSupabaseProxy(request, env, url);

    const homepage = await serveHomepage(request, env, url);
    if (homepage) return homepage;

    const linkFile = path.match(RELEASE_LINK_FILE);
    if (linkFile && request.method === "GET") return serveReleaseLink(request, env, linkFile[1]);
    if (isProtectedPage(decodedPath(path))) return serveProtectedPage(request, env, url);

    return env.ASSETS.fetch(request);
  },
};
