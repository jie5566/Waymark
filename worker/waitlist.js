// Wayrise · waitlist for the public site (index.html at the repo root, https://wayri.se).
//
//   POST /waitlist        {email, lang, source, website}  -> {ok: true}   open, no account needed
//   POST /waitlist/list                                    -> {count, people: [...]}   owner only (routed in index.js)
//
// Only the email address, the page language, where the sign-up came from and the time are stored,
// in the same EU D1 database as everything else. "website" is a hidden field people never see:
// if it is filled in, a bot sent the form and the request is quietly accepted and ignored.
// The answer is the same whether or not the address was already on the list, so the form can't be
// used to find out who signed up. To be removed, people reply to the welcome email (replies go to REPLY_TO, else OWNER_EMAIL).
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
  ready = true;
}

const normEmail = e => String(e || "").trim().toLowerCase();
const validEmail = e => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

const MAIL = {
  en: {
    subject: "You're on the Wayrise waitlist",
    text: "Thanks for joining the Wayrise waitlist.\n\nWayrise is a job-search companion that maps your effort, not just your outcomes. We'll email you once when it opens. That's all.\n\nThe way rises as you walk.\n\nIf you didn't sign up, or want to be removed, just reply to this email.",
  },
  sv: {
    subject: "Du står på väntelistan till Wayrise",
    text: "Tack för att du skrev upp dig på väntelistan till Wayrise.\n\nWayrise följer med dig i jobbsökandet och visar allt du gör, inte bara resultaten. Vi mejlar dig en gång när det öppnar. Inget mer.\n\nVägen växer medan du går.\n\nOm det inte var du, eller om du vill bli borttagen, svara bara på det här mejlet.",
  },
};

async function sendWelcome(env, email, lang) {
  if (!env.RESEND_API_KEY) return;
  const m = MAIL[lang] || MAIL.en;
  const from = env.WAITLIST_FROM || env.MAIL_FROM || "Wayrise <onboarding@resend.dev>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [email], subject: m.subject, text: m.text, ...((env.REPLY_TO || env.OWNER_EMAIL) ? { reply_to: env.REPLY_TO || env.OWNER_EMAIL } : {}) }),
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
    const res = await db.prepare("INSERT OR IGNORE INTO waitlist (email, lang, source, created_at) VALUES (?1, ?2, ?3, ?4)")
      .bind(email, lang, source, now).run();
    if (res.meta?.changes) ctx.waitUntil(Promise.all([sendWelcome(env, email, lang), addContact(env, email, lang, source)]));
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
