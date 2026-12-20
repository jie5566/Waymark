# Wayrise · job-search map

Working name; the app was first called Waymark. Storage keys (`waymark.v1` etc.), the Worker (`waymark-ai`), the database and the repo keep the old name so existing records and sync keep working. They will be renamed together once the name is final.

A Jvision product. The current version is in `app/version.json`.

## Addresses

- `https://wayri.se` — the public website with the waitlist (`index.html` at the repo root)
- `https://wayri.se/app/` — the app (`app/`); `app.wayri.se` redirects here
- `https://api.wayri.se` — the backend (Cloudflare Worker `waymark-ai`; the `workers.dev` address still works)

The front end is served by GitHub Pages from the root of `main`, with the custom domain in `CNAME`. DNS for `wayri.se` is on Cloudflare (registrar: Loopia).

A small app that records a job search and lets you see the road you have walked, not only the outcomes. Works on phone and desktop. The interface is in English and Swedish, chosen from the browser's language (Swedish browsers start in Swedish, everything else in English).

## Structure

```
index.html                  Public website with the waitlist (self-contained: one file, its own styles and script)
about.html                  The story behind Wayrise (English and Swedish)
privacy.html                Privacy notice for the waitlist (English and Swedish)
CNAME                       GitHub Pages custom domain (wayri.se)
site/index.html             Old /site/ address; forwards to the website
brand/                      Logo, icons and favicon, shared by the website and the app
app/index.html              App shell (top bar, map, log, review, phone tab bar)
app/styles.css              Styles; cool palette; ≥900px wide = desktop layout (map left, side panel right)
app/config.js               The AI endpoint; empty = simple mode only (no AI)
app/version.json            Latest version and minimum usable version (see "Versions" below)
app/js/version.js           Version numbers, update check, "please reload" notice
scripts/release.sh          Bumps the version numbers for a release
app/js/i18n.js              Interface text in English and Swedish (Swedish needs a native check before launch)
app/js/store.js             Data: stored in this browser first, synced to Cloudflare D1 (EU) when signed in
app/js/auth.js              Sign-in with a code sent by email; works without an account on one device
app/js/map.js               Generated terrain, fog, the base camp and the directions on the map
app/js/ai.js                Calls the Worker; falls back to simple built-in replies when the AI is unavailable
app/js/app.js               Conversation, draft cards, direction suggestions, weekly review, your directions
app/js/jobs.js              Today's jobs: a few matching roles a day from Platsbanken; "I applied" goes straight into the log
worker/index.js             Backend (Cloudflare Worker): holds the Gemini key, reads job links, returns structured drafts; sync; delete data
worker/auth.js              Accounts: email codes, sessions, delete account
worker/items.js             The synced records table, one set of rows per user
worker/usage.js             AI usage log (tokens per call) and daily limits
worker/jobs.js              Daily job discovery: fetch, AI analysis, scoring (see worker/README.md)
worker/waitlist.js          Waitlist sign-ups from the website, kept in D1; owner can list them
worker/companies.js         Followed companies: detects the hiring system (Teamtailor / Greenhouse / Lever / Ashby) and reads their jobs
```

## How data flows

1. You paste a link or type in "Log".
2. The app sends the message, the recent conversation, your open directions, the topics in use and this week's numbers to the Cloudflare Worker.
3. The Worker tries to read the linked page (pages behind a login can't be read; the AI then asks for the company and role), then calls Gemini for a fixed JSON shape: a short reply, 0–3 quick replies, and draft records. The AI may only put a record in one of your directions, or leave it in the base camp.
4. Drafts appear in a card above the conversation. You can edit them in place; nothing counts until you press Save, and then the map grows.
5. When three or more camp records share a topic (and at least one is an application or something you made), the app suggests opening that topic as a new direction. You decide.

## Backend settings (Cloudflare)

The Worker is deployed by Cloudflare on every push to `main`; see `worker/README.md`. Set in the Cloudflare dashboard:

- `GEMINI_API_KEY` (secret): the Gemini key. It lives only on the server, never in front-end code. Switch to a paid-tier key before other people use the app.
- `RESEND_API_KEY` (secret), `MAIL_FROM` (set in `worker/wrangler.toml`: `Wayrise <hello@wayri.se>`): sends sign-in codes through Resend from the verified domain wayri.se.
- `OWNER_EMAIL`: the owner's email. The account signed in with it owns every record synced before accounts existed, and is currently the only one with job discovery.
- Optional: `APP_TOKEN` (the old access code; delete it once every device has signed in), `AUTH_PEPPER`, `GEMINI_MODEL`, `ALLOWED_ORIGIN` (default `https://wayri.se,https://jie5566.github.io`), `DAILY_AI_LIMIT` (owner's AI calls per day, default 150), `FREE_DAILY_AI_LIMIT` (everyone else, default 10).

**Accounts:** sign in with a code sent by email. Without signing in the app still works: records stay on this device and the companion uses simple mode (keyword rules and fixed follow-up questions). Signing in turns on the AI companion and cloud sync. When the AI can't be reached or the day's allowance is used up, the app also switches to simple mode and still saves the record.

Settings → AI usage shows today's and this month's calls and tokens.

## Website and waitlist

`index.html` (repo root) is the public page: the slogan "The way rises as you walk.", a short animated map where the fog clears as steps appear, and a waitlist form (English and Swedish, chosen from the browser). It is served at `https://wayri.se/`; the old `/site/` address forwards there.

The form posts to the Worker's `POST /waitlist`, which stores the email address, page language, source and time in D1 (table `waitlist`, EU) and, when Resend is set up, sends one short "you're on the list" email and adds the address to Resend Contacts. Read and export the list in Resend (Audience → Contacts); the launch announcement can go out from there as a Broadcast, with unsubscribe handled by Resend. Add `?ref=linkedin` (or any word) to the link you share to see where sign-ups came from. The owner can read the list with `POST /waitlist/list` while signed in. `ALLOWED_ORIGIN` must include `https://wayri.se` (comma-separated list).

## Run locally / publish

- Locally: run `python3 -m http.server 8000` in this folder and open http://localhost:8000
- Publish: the whole folder can go to GitHub Pages, Netlify or Vercel; there is no build step.
- On a phone, open it in the browser and use "Add to Home Screen" to use it like an app.

## Versions

A web app updates itself: after a push to `main`, people get the new version the next time they open it. What needs guarding against is **pages that stay open** (a home-screen app may not be closed for days) and **browser caches**, which keep reading and writing data with old code.

Three version numbers, all in `app/js/version.js`:

| Name | Covers | Change it when |
|---|---|---|
| `APP_VERSION` | the front-end code | every release |
| `DATA_SCHEMA` | the shape of saved records | the shape changes (add a step to `MIGRATIONS` in `store.js` too) |
| `API_VERSION` | the contract between app and Worker | a request or response changes so the other side can't read it |

How an old version finds out it is old:

1. On start, when it comes back to the foreground, and every 30 minutes, the app reads `app/version.json`. A newer version shows "New version, reload" at the bottom. Below `minVersion`, a full-screen notice asks to reload and cloud sync pauses.
2. Every request to the Worker carries `x-waymark-client`. Below the Worker's `MIN_CLIENT` it answers 426, and the app shows the same full-screen notice.
3. Data in the cloud or a backup with a newer shape than the code understands is not merged or overwritten; the app asks to reload. The sync cursor does not move, so the data arrives after reloading.

**A normal release**

```bash
./scripts/release.sh 0.2.1
git commit -am "Release 0.2.1" && git push
```

The script updates `version.js`, `version.json` and the `?v=` stamps in `app/index.html` (so browsers never mix old and new files).

**A release that old versions must not keep using** (for example a data-shape change)

```bash
./scripts/release.sh 0.3.0 --min 0.3.0
```

Then set the Worker variable `MIN_CLIENT = 0.3.0` in the Cloudflare dashboard (or change the constant in `worker/index.js`). Old pages then notice on their own, and can't write to the cloud either.

Note: versions before 0.2.0 don't have this code and don't send a version; the Worker treats them as 0.0.0. With `MIN_CLIENT` at 0.0.0 they are unaffected; if it is raised later they get 426 and only show an ordinary error.

## Possible next steps

- Map icons that are easier to tell apart, with rest in the legend
- Each direction generates its own skill dimensions from its job posts
- Story threads: link records about the same company or person
- Job discovery as an optional module for every user
- Show and remind about the "next step" the AI suggests
