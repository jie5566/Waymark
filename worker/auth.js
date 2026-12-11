// Wayrise · accounts: sign in with a one-time code sent by email.
//
//   POST /auth/start   {email, lang}  -> emails a 6-digit code (valid 10 minutes, 5 tries)
//   POST /auth/verify  {email, code}  -> {token, account}; creates the account on first sign-in
//   POST /auth/me                      -> {account}
//   POST /auth/logout                  -> ends this device's session
//
// Every other route needs "Authorization: Bearer <token>". Only hashes of codes and tokens are stored.
// Accounts live in this Worker's own D1 database (EU), not in a third-party sign-in service.
//
// Settings (Cloudflare dashboard):
//   RESEND_API_KEY (secret)  sends the email through Resend
//   MAIL_FROM                e.g. "Wayrise <login@your-domain.se>" (the domain must be verified in Resend)
//   OWNER_EMAIL              the app owner's address; that account keeps the existing data and the owner-only features
//   DEV_LOG_CODES = "1"      testing only: without RESEND_API_KEY, write the code to the Worker log instead of emailing it

import { OWNER } from "./usage.js";

const CODE_TTL = 10 * 60 * 1000;
const SESSION_TTL = 90 * 864e5;
const MAX_TRIES = 5;
const SENDS_PER_EMAIL_HOUR = 5;
const SENDS_PER_IP_HOUR = 20;
const RESEND_GAP = 45 * 1000;

let ready = false;
export async function ensureAuthTables(db) {
  if (ready) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, plan TEXT NOT NULL DEFAULT 'free', created_at INTEGER NOT NULL, last_seen INTEGER)"),
    db.prepare("CREATE TABLE IF NOT EXISTS login_codes (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS login_sends (k TEXT NOT NULL, ts INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS login_sends_k ON login_sends (k, ts)"),
    db.prepare("CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)"),
  ]);
  ready = true;
}

const enc = new TextEncoder();
async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const hashCode = (env, email, code) => sha256(`code:${env.AUTH_PEPPER || ""}:${email}:${code}`);
const hashToken = token => sha256("session:" + token);
function randomCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, "0");
}
function randomToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export const normEmail = e => String(e || "").trim().toLowerCase();
const validEmail = e => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const isOwnerEmail = (env, email) => !!env.OWNER_EMAIL && normEmail(env.OWNER_EMAIL) === email;

function accountOf(user) {
  return { email: user.email, owner: user.id === OWNER, plan: user.plan };
}

// ---------- email ----------
const MAIL = {
  zh: (c) => ({ subject: `Wayrise 登录验证码：${c}`, text: `你的 Wayrise 登录验证码是 ${c}\n\n10 分钟内有效。如果不是你本人在登录，可以忽略这封邮件。` }),
  en: (c) => ({ subject: `Your Wayrise sign-in code: ${c}`, text: `Your Wayrise sign-in code is ${c}\n\nIt is valid for 10 minutes. If you didn't try to sign in, you can ignore this email.` }),
  sv: (c) => ({ subject: `Din inloggningskod till Wayrise: ${c}`, text: `Din inloggningskod till Wayrise är ${c}\n\nDen gäller i 10 minuter. Om det inte var du som loggade in kan du bortse från mejlet.` }),
};
async function sendCode(env, email, code, lang) {
  const m = (MAIL[lang] || MAIL.en)(code);
  if (!env.RESEND_API_KEY) {
    if (env.DEV_LOG_CODES === "1") { console.log("DEV sign-in code", email, code); return true; }
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM || "Wayrise <onboarding@resend.dev>", to: [email], subject: m.subject, text: m.text }),
  });
  if (!res.ok) console.log("resend error", res.status, (await res.text()).slice(0, 300));
  return res.ok;
}

// ---------- routes ----------
export async function handleAuth(path, req, env, json) {
  if (!env.DB) return json({ error: "no database bound" }, 503);
  const db = env.DB;
  await ensureAuthTables(db);
  let body; try { body = await req.json(); } catch { body = {}; }
  const now = Date.now();

  if (path === "/auth/start") {
    const email = normEmail(body.email);
    if (!validEmail(email)) return json({ error: "bad_email" }, 400);
    const ip = req.headers.get("cf-connecting-ip") || "unknown";
    const hour = now - 3600e3;
    await db.prepare("DELETE FROM login_sends WHERE ts < ?1").bind(hour).run();
    const count = async k => (await db.prepare("SELECT COUNT(*) AS n FROM login_sends WHERE k = ?1 AND ts >= ?2").bind(k, hour).first())?.n || 0;
    const prev = await db.prepare("SELECT sent_at FROM login_codes WHERE email = ?1").bind(email).first();
    if (prev && now - prev.sent_at < RESEND_GAP) return json({ error: "too_soon", retryIn: Math.ceil((RESEND_GAP - (now - prev.sent_at)) / 1000) }, 429);
    if (await count("e:" + email) >= SENDS_PER_EMAIL_HOUR || await count("i:" + ip) >= SENDS_PER_IP_HOUR) return json({ error: "too_many" }, 429);
    const code = randomCode();
    await db.batch([
      db.prepare("INSERT INTO login_codes (email, code_hash, expires, tries, sent_at) VALUES (?1, ?2, ?3, 0, ?4) " +
        "ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires = excluded.expires, tries = 0, sent_at = excluded.sent_at")
        .bind(email, await hashCode(env, email, code), now + CODE_TTL, now),
      db.prepare("INSERT INTO login_sends (k, ts) VALUES (?1, ?2)").bind("e:" + email, now),
      db.prepare("INSERT INTO login_sends (k, ts) VALUES (?1, ?2)").bind("i:" + ip, now),
    ]);
    if (!await sendCode(env, email, code, body.lang)) {
      await db.prepare("DELETE FROM login_codes WHERE email = ?1").bind(email).run();
      return json({ error: "email_unavailable" }, 503);
    }
    return json({ ok: true });
  }

  if (path === "/auth/verify") {
    const email = normEmail(body.email), code = String(body.code || "").replace(/\D/g, "");
    const row = await db.prepare("SELECT code_hash, expires, tries FROM login_codes WHERE email = ?1").bind(email).first();
    if (!row || row.expires < now || row.tries >= MAX_TRIES) return json({ error: "code_expired" }, 400);
    if (code.length !== 6 || await hashCode(env, email, code) !== row.code_hash) {
      await db.prepare("UPDATE login_codes SET tries = tries + 1 WHERE email = ?1").bind(email).run();
      return json({ error: "code_wrong", triesLeft: Math.max(0, MAX_TRIES - row.tries - 1) }, 400);
    }
    await db.prepare("DELETE FROM login_codes WHERE email = ?1").bind(email).run();
    let user = await db.prepare("SELECT id, email, plan FROM users WHERE email = ?1").bind(email).first();
    if (!user) {
      // The owner's account takes the fixed id "owner", so the records synced before accounts existed are already theirs.
      const id = isOwnerEmail(env, email) ? OWNER : "u_" + randomToken().slice(0, 20);
      await db.prepare("INSERT OR IGNORE INTO users (id, email, plan, created_at, last_seen) VALUES (?1, ?2, ?3, ?4, ?4)")
        .bind(id, email, id === OWNER ? "owner" : "free", now).run();
      user = await db.prepare("SELECT id, email, plan FROM users WHERE email = ?1").bind(email).first();
    }
    const token = randomToken();
    await db.batch([
      db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires) VALUES (?1, ?2, ?3, ?4)").bind(await hashToken(token), user.id, now, now + SESSION_TTL),
      db.prepare("DELETE FROM sessions WHERE expires < ?1").bind(now),
    ]);
    return json({ token, account: accountOf(user) });
  }

  const user = await userFromRequest(req, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  if (path === "/auth/me") return json({ account: accountOf(user) });
  if (path === "/auth/logout") {
    const token = bearer(req);
    if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(await hashToken(token)).run();
    return json({ ok: true });
  }
  return json({ error: "not found" }, 404);
}

const bearer = req => (req.headers.get("authorization") || "").match(/^Bearer\s+([A-Za-z0-9_-]{20,})$/)?.[1] || "";

// The signed-in user for this request, or null. Sessions slide: each use within 90 days extends them.
export async function userFromRequest(req, env) {
  const token = bearer(req);
  if (!token || !env.DB) return null;
  await ensureAuthTables(env.DB);
  const now = Date.now();
  const row = await env.DB.prepare(
    "SELECT u.id, u.email, u.plan, s.expires, s.token_hash FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1"
  ).bind(await hashToken(token)).first();
  if (!row || row.expires < now) return null;
  if (row.expires - now < SESSION_TTL - 864e5) {
    await env.DB.batch([
      env.DB.prepare("UPDATE sessions SET expires = ?1 WHERE token_hash = ?2").bind(now + SESSION_TTL, row.token_hash),
      env.DB.prepare("UPDATE users SET last_seen = ?1 WHERE id = ?2").bind(now, row.id),
    ]);
  }
  return { id: row.id, email: row.email, plan: row.plan };
}

// Delete the account itself: sessions, sign-in codes and the user row. Records are handled by the caller.
export async function deleteAccount(env, user) {
  await ensureAuthTables(env.DB);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?1").bind(user.id),
    env.DB.prepare("DELETE FROM login_codes WHERE email = ?1").bind(user.email),
    env.DB.prepare("DELETE FROM users WHERE id = ?1").bind(user.id),
  ]);
}
