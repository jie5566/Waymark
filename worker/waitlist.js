// Wayrise · waitlist for the public site (index.html at the repo root, https://wayri.se).
//
//   POST /waitlist        {email, lang, source, website}  -> {ok: true}   open, no account needed
//   POST /waitlist/list                                    -> {count, people: [...]}   owner only (routed in index.js)
//
// Only the email address, the page language, where the sign-up came from and the time are stored,
// in the same EU D1 database as everything else. "website" is a hidden field people never see:
// if it is filled in, a bot sent the form and the request is quietly accepted and ignored.
// The answer is the same whether or not the address was already on the list, so the form can't be
// used to find out who signed up.
//
// Leaving the list: every sign-up gets a random token. The welcome email carries a link with it
// (GET /waitlist/unsubscribe?t=... shows a page with one button) and the List-Unsubscribe headers, so mail
// apps can offer one-click unsubscribe (POST to the same address). Unsubscribing deletes the row from D1 and
// marks the Resend contact as unsubscribed. Replies to the welcome email still go to REPLY_TO, else OWNER_EMAIL.
//
// When RESEND_API_KEY is set, a new sign-up gets one short "you're on the list" email
// (sender: WAITLIST_FROM, else MAIL_FROM; the domain must be verified in Resend), and is added to
// Resend's Contacts, which is where the owner reads, exports and later emails the list
// (Resend handles unsubscribes for broadcasts). Optional RESEND_SEGMENT_ID puts them in that segment.
// The API key needs full access to create contacts; a sending-only key just skips this step.
// D1 keeps its own copy either way.

const HITS_PER_IP_HOUR = 10;

let ready = false;
async function ensure(db) {
  if (ready) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS waitlist (email TEXT PRIMARY KEY, lang TEXT, source TEXT, created_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS waitlist_hits (k TEXT NOT NULL, ts INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS waitlist_hits_k ON waitlist_hits (k, ts)"),
  ]);
  // added later: the token behind each person's unsubscribe link (fails harmlessly once the column exists)
  try { await db.prepare("ALTER TABLE waitlist ADD COLUMN unsub TEXT").run(); } catch {}
  ready = true;
}

const API_BASE = env => (env.API_BASE || "https://api.wayri.se").replace(/\/$/, "");
const newToken = () => crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
const unsubUrl = (env, token) => `${API_BASE(env)}/waitlist/unsubscribe?t=${token}`;

const normEmail = e => String(e || "").trim().toLowerCase();
const validEmail = e => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

const MAIL = {
  en: {
    subject: "You're on the Wayrise waitlist",
    text: "Thanks for joining the Wayrise waitlist.\n\nWayrise is a job-search companion that maps your effort, not just your outcomes. We'll email you once when it opens. That's all.\n\nThe way rises as you walk.\n\nIf you didn't sign up, or want to leave the list, use this link:\n{unsub}",
  },
  sv: {
    subject: "Du står på väntelistan till Wayrise",
    text: "Tack för att du skrev upp dig på väntelistan till Wayrise.\n\nWayrise följer med dig i jobbsökandet och visar allt du gör, inte bara resultaten. Vi mejlar dig en gång när det öppnar. Inget mer.\n\nVägen växer medan du går.\n\nOm det inte var du, eller om du vill lämna listan, använd den här länken:\n{unsub}",
  },
};

async function sendWelcome(env, email, lang, token) {
  if (!env.RESEND_API_KEY) return;
  const m = MAIL[lang] || MAIL.en;
  const from = env.WAITLIST_FROM || env.MAIL_FROM || "Wayrise <onboarding@resend.dev>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from, to: [email], subject: m.subject, text: m.text.replace("{unsub}", unsubUrl(env, token)),
        headers: { "List-Unsubscribe": `<${unsubUrl(env, token)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        ...((env.REPLY_TO || env.OWNER_EMAIL) ? { reply_to: env.REPLY_TO || env.OWNER_EMAIL } : {}),
      }),
    });
    if (!res.ok) console.log("waitlist mail error", res.status, (await res.text()).slice(0, 300));
  } catch (e) {
    console.log("waitlist mail failed", String(e).slice(0, 200));
  }
}

// Add the person to Resend Contacts, with language and source when Resend accepts them.
async function addContact(env, email, lang, source) {
  if (!env.RESEND_API_KEY) return;
  const send = body => fetch("https://api.resend.com/contacts", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const base = { email, unsubscribed: false, ...(env.RESEND_SEGMENT_ID ? { segments: [{ id: env.RESEND_SEGMENT_ID }] } : {}) };
  try {
    let res = await send({ ...base, properties: { language: lang, source } });
    // custom properties may not exist in the Resend account yet: save the contact without them
    if (!res.ok && res.status !== 401 && res.status !== 403) res = await send(base);
    if (!res.ok) console.log("waitlist contact error", res.status, (await res.text()).slice(0, 300));
  } catch (e) {
    console.log("waitlist contact failed", String(e).slice(0, 200));
  }
}

export async function handleWaitlist(path, req, env, ctx, json) {
  if (!env.DB) return json({ error: "no database bound" }, 503);
  const db = env.DB;
  await ensure(db);
  let body; try { body = await req.json(); } catch { body = {}; }
  const now = Date.now();
  const ip = req.headers.get("cf-connecting-ip") || "unknown";

  // at most a few sign-ups per network address per hour
  const hour = now - 3600e3;
  await db.prepare("DELETE FROM waitlist_hits WHERE ts < ?1").bind(hour).run();
  const n = (await db.prepare("SELECT COUNT(*) AS n FROM waitlist_hits WHERE k = ?1 AND ts >= ?2").bind("i:" + ip, hour).first())?.n || 0;
  if (n >= HITS_PER_IP_HOUR) return json({ error: "too_many" }, 429);
  await db.prepare("INSERT INTO waitlist_hits (k, ts) VALUES (?1, ?2)").bind("i:" + ip, now).run();

  if (path === "/waitlist") {
    if (body.website) return json({ ok: true }); // hidden field filled in: a bot
    const email = normEmail(body.email);
    if (!validEmail(email)) return json({ error: "bad_email" }, 400);
    const lang = ["en", "sv"].includes(body.lang) ? body.lang : "en";
    const source = String(body.source || "site").replace(/[^\w.-]/g, "").slice(0, 40) || "site";
    const token = newToken();
    const res = await db.prepare("INSERT OR IGNORE INTO waitlist (email, lang, source, created_at, unsub) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(email, lang, source, now, token).run();
    if (res.meta?.changes) ctx.waitUntil(Promise.all([sendWelcome(env, email, lang, token), addContact(env, email, lang, source)]));
    return json({ ok: true });
  }

  return json({ error: "not found" }, 404);
}

// For the owner: everyone on the list, newest first.
export async function listWaitlist(env, json) {
  if (!env.DB) return json({ error: "no database bound" }, 503);
  await ensure(env.DB);
  const { results } = await env.DB.prepare("SELECT email, lang, source, created_at FROM waitlist ORDER BY created_at DESC LIMIT 5000").all();
  return json({ count: results.length, people: results.map(r => ({ email: r.email, lang: r.lang, source: r.source, joined: new Date(r.created_at).toISOString() })) });
}

// ---------- leaving the list ----------

const PAGE = {
  en: {
    title: "Leave the Wayrise waitlist",
    ask: "Leave the waitlist?",
    askNote: "We won't email you again. You can always join later at wayri.se.",
    button: "Leave the waitlist",
    done: "You're off the list.",
    doneNote: "We've removed your email address. Thank you for having been part of it.",
    gone: "You're not on the list.",
    goneNote: "This link has already been used, or the address was removed earlier.",
    back: "Back to wayri.se",
  },
  sv: {
    title: "Lämna väntelistan till Wayrise",
    ask: "Lämna väntelistan?",
    askNote: "Vi mejlar dig inte igen. Du kan alltid skriva upp dig igen på wayri.se.",
    button: "Lämna väntelistan",
    done: "Du är borttagen från listan.",
    doneNote: "Vi har tagit bort din mejladress. Tack för att du var med.",
    gone: "Du står inte på listan.",
    goneNote: "Länken har redan använts, eller så togs adressen bort tidigare.",
    back: "Tillbaka till wayri.se",
  },
};

// A quiet page in the Wayrise design system: mist ground, ink text, one filled button, one blue link.
function page(lang, heading, note, form) {
  const t = PAGE[lang] || PAGE.en;
  const esc = v => String(v).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const html = `<!doctype html><html lang="${lang === "sv" ? "sv" : "en"}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(t.title)}</title><link rel="icon" href="https://wayri.se/brand/favicon.ico">
<link href="https://fonts.googleapis.com/css2?family=Nunito+Sans:opsz,wght@6..12,400&display=swap" rel="stylesheet">
<style>
body{margin:0;background:#F2F4F7;color:#1E2329;font-family:"Nunito Sans",system-ui,sans-serif;font-size:15px;line-height:24px}
main{max-width:560px;padding:96px 28px}
h1{margin:0;font-weight:400;font-size:26px;line-height:32px}
p{margin:16px 0 0;color:#5E6670}
button{margin-top:40px;height:44px;border:none;border-radius:999px;background:#1E2329;color:#fff;padding:0 22px;font:inherit;cursor:pointer}
a{display:inline-flex;align-items:center;min-height:44px;margin-top:32px;color:#2F5D8C;text-decoration:none}
:focus-visible{outline:2px solid #2F5D8C;outline-offset:2px;border-radius:8px}
</style></head><body><main>
<h1>${esc(heading)}</h1><p>${esc(note)}</p>
${form ? `<form method="post"><button type="submit">${esc(t.button)}</button></form>` : `<a href="https://wayri.se/">${esc(t.back)}</a>`}
</main></body></html>`;
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

async function markUnsubscribed(env, email) {
  if (!env.RESEND_API_KEY) return;
  try {
    const res = await fetch(`https://api.resend.com/contacts/${encodeURIComponent(email)}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ unsubscribed: true }),
    });
    if (!res.ok && res.status !== 404) console.log("waitlist unsubscribe error", res.status, (await res.text()).slice(0, 300));
  } catch (e) {
    console.log("waitlist unsubscribe failed", String(e).slice(0, 200));
  }
}

// GET shows a page with one button (so link scanners in mail apps can't unsubscribe anyone by opening it);
// POST, from that button or from a mail app's one-click unsubscribe, removes the person.
export async function handleUnsubscribe(req, env, ctx) {
  if (!env.DB) return new Response("Not available", { status: 503 });
  await ensure(env.DB);
  const url = new URL(req.url);
  const token = (url.searchParams.get("t") || "").replace(/[^a-f0-9]/gi, "").slice(0, 64);
  const row = token.length >= 32
    ? await env.DB.prepare("SELECT email, lang FROM waitlist WHERE unsub = ?1").bind(token).first()
    : null;
  const lang = row?.lang === "sv" || (!row && (req.headers.get("accept-language") || "").toLowerCase().startsWith("sv")) ? "sv" : "en";
  const t = PAGE[lang];
  if (!row) return page(lang, t.gone, t.goneNote, false);
  if (req.method !== "POST") return page(lang, t.ask, t.askNote, true);
  await env.DB.prepare("DELETE FROM waitlist WHERE unsub = ?1").bind(token).run();
  ctx.waitUntil(markUnsubscribed(env, row.email));
  return page(lang, t.done, t.doneNote, false);
}
