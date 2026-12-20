# waymark-ai (Cloudflare Worker for Wayrise)

Deployed automatically by Cloudflare Workers Builds on every push to `main` (root path `/worker`, deploy command `npx wrangler deploy`).

Settings in the Cloudflare dashboard, never in this repo:
- `GEMINI_API_KEY` (secret) — Gemini API key. Use a paid-tier key before other people use the app (Gemini's terms require paid services for users in the EU, Switzerland and the UK).
- `RESEND_API_KEY` (secret) — sends sign-in codes through [Resend](https://resend.com).
- `MAIL_FROM` — sender, e.g. `Wayrise <login@your-domain.se>`; the domain must be verified in Resend. Without it the Worker uses `onboarding@resend.dev`, which Resend only delivers to the Resend account's own address (enough for the owner to test).
- `OWNER_EMAIL` — the owner's email. That account gets the fixed id `owner`, keeps every record synced before accounts existed, and is the only one with job discovery.
- optional: `APP_TOKEN` (the old access code; still accepted as the owner until every device has signed in, then delete it), `AUTH_PEPPER` (secret mixed into stored code hashes), `GEMINI_MODEL`, `ALLOWED_ORIGIN`, `DAILY_AI_LIMIT` (owner's AI calls per day, default 150), `FREE_DAILY_AI_LIMIT` (everyone else, default 10), `DEV_LOG_CODES=1` (testing only: without Resend, codes go to the Worker log).

Accounts (`auth.js`): `POST /auth/start {email, lang}` emails a 6-digit code (10 minutes, 5 tries; at most one send per 45 s, 5 per hour per address and 20 per hour per IP). `POST /auth/verify {email, code}` returns a session token (90 days, extended on use) and creates the account on first sign-in. `POST /auth/me`, `POST /auth/logout`. Every other route needs `Authorization: Bearer <token>`. Only SHA-256 hashes of codes and tokens are stored; tables `users`, `login_codes`, `login_sends`, `sessions` in D1.

Without signing in the app still works on its own device, with simple built-in replies instead of AI and no sync. When the AI is unreachable or a user's daily allowance is used up, the app falls back to the same simple replies and still logs the record.

Cloud sync: `POST /sync` stores each user's records in the D1 database `waymark` (binding `DB`, EU jurisdiction).
Table `items(user_id, id, kind, updated_at, deleted, data, server_ts)`, keyed by `(user_id, id)`; newer `updated_at` wins;
`server_ts` is the sync cursor. A table from before accounts is converted on first use, all rows going to the owner (`items.js`).

Job discovery (`jobs.js`): a daily cron (05:17 UTC) reads new design jobs near Stockholm from Platsbanken
(Arbetsförmedlingen's open JobSearch API, CC0, no key), stores them in D1 table `jobs`, profiles new ads with Gemini
(same rubric as logged applications plus a one-line summary in zh/en/sv) and scores them against the average focus of
the jobs you applied for (from synced entries). `POST /jobs` (owner only for now): `{action: "list" | "set" | "settings" | "refresh"}`.
Search words, radius and picks per day are editable in the app under Settings → Job discovery.

Followed companies (`companies.js`): paste a careers link in Settings and the Worker detects its applicant tracking
system (Teamtailor incl. custom domains, Greenhouse, Lever, Ashby) and reads that system's public job feed every day.
Only design titles in the places listed in `placeWords` (Stockholm, Sweden, remote, …) are kept. Up to 20 companies.

AI usage (`usage.js`): every Gemini call writes a row to D1 table `usage` (user, day, feature, model, input/output tokens).
Chat and re-analysis count toward the user's daily limit (429 `daily_limit` when used up); the daily job run is logged as `system`
and not limited. `POST /usage` returns today's and this month's totals.

Delete all data: `POST /account/delete` with `{"confirm": "DELETE"}` replaces the user's records with tombstones (id only),
so their other devices delete their copies on the next sync, and deletes their usage log (for the owner also the job list and
settings). With `"account": true` the account itself is deleted too: records, sessions and the user row.

Waitlist (`waitlist.js`): `POST /waitlist {email, lang, source, website}` is open without an account and outside the app's version check. It stores email, language, source and time in D1 table `waitlist` (the same answer whether or not the address was already there), ignores requests with the hidden `website` field filled in (bots), allows 10 requests per IP per hour, and sends one welcome email to new addresses through Resend (sender `WAITLIST_FROM`, else `MAIL_FROM`; replies go to `REPLY_TO` (hello@wayri.se), else `OWNER_EMAIL`, which is how people ask to be removed), and adds them to Resend Contacts (with `language` and `source` properties when the account has them; optional `RESEND_SEGMENT_ID`). The Resend key needs full access for contacts. Read and export the list in Resend → Audience; send the launch email from there as a Broadcast. `POST /waitlist/list` (owner only) returns everyone on the list. `ALLOWED_ORIGIN` may list several origins, comma-separated.

Linked pages are only read when they are ordinary public web addresses (http/https, no IP addresses or local names);
redirects are followed by hand, at most 3, and each hop is checked.
