# StudyMentor

One student. One AI mentor. One task at a time.

A complete web app: a Node.js server, a built-in SQLite database and a plain HTML, CSS and JavaScript front end. There is no build step.

## Run it on your computer

1. Install [Node.js](https://nodejs.org) (version 24 recommended, 22.13 or later required).
2. In this folder, run `npm install`.
3. Copy `.env.example` to `.env` and add **one** AI key:
   - `GEMINI_API_KEY`: free tier available. Create it in [Google AI Studio](https://aistudio.google.com).
   - `ANTHROPIC_API_KEY`: paid. Create it in the [Claude Console](https://platform.claude.com). API use is billed separately from a Claude chat plan.
4. Run `npm start` and open http://localhost:3000.

Without a key the site still runs: sign up, sign in, manual marks and settings work. Marksheet reading, the interview, syllabus analysis, lessons, quizzes and the tutor need the key.

Run the automated tests with `npm test`. They use a stand-in AI, so they need no key and cost nothing.

## Put it online (Render)

The app stores everything in one database file, so the host **must keep a persistent disk**. Without one, every account is lost when the server restarts. On Render this needs a paid instance. Check current prices first.

1. Create a private repository on GitHub and upload this folder. Do not upload `.env`, `data` or `node_modules`.
2. In Render, choose **New > Blueprint** and select the repository. `render.yaml` sets up the service and disk.
3. Enter `GEMINI_API_KEY` (or `ANTHROPIC_API_KEY`), `CONTACT_EMAIL` and `APP_URL`. `APP_URL` is your exact address, such as `https://studymentor-xxxx.onrender.com`, with no trailing slash. If you only know it after the first deploy, add it then and redeploy. Change it too if you add your own domain.
4. Open the site, create an account and go through every step with your own marksheet and syllabus.

### Other hosts

Any host that runs a Node server or Docker works (Railway, Fly.io, a VPS). Mount a persistent volume and set `DATA_DIR` to it. With Docker:

```
docker build -t studymentor .
docker run -p 3000:3000 -v studymentor-data:/data --env-file .env studymentor
```

Remove any `DATA_DIR` line from `.env` for Docker. Use https in public: sign-in cookies and notifications require it.

Serverless or static hosting (Netlify, GitHub Pages, Vercel's standard setup) is **not** suitable, because the app needs a running server and a disk.

Run **one instance only**. The database and reminder scheduler are designed for a single server.

## Settings (environment variables)

| Name | Purpose | Default |
|---|---|---|
| `GEMINI_API_KEY` | Turns on AI using Google Gemini (has a free tier). Stays on the server. | none |
| `ANTHROPIC_API_KEY` | Turns on AI using Claude (paid). Stays on the server. | none |
| `AI_PROVIDER` | `gemini` or `anthropic`. Chosen from the key if empty. | automatic |
| `APP_URL` | Your public address | worked out from the request |
| `CONTACT_EMAIL` | Sent to push services | `admin@example.com` |
| `AI_MODEL` | Model used | `gemini-2.5-flash` or `claude-sonnet-5-5` |
| `AI_DAILY_LIMIT` | AI requests per student per day | 60 |
| `AI_GLOBAL_DAILY_LIMIT` | AI requests for the whole site per day | 2000 |
| `DATA_DIR` | Database folder | `./data` |
| `TRUST_PROXY` | Number of proxies in front of the app | 1 in production |
| `CRON_SECRET` | Enables `POST /api/cron/tick` | off |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Push keys | generated and stored in the database |

The limits count requests, not money. With Gemini's free tier, also keep the limits low so Google's free quota is not used up. With Claude, set a spending limit in the Claude Console, and lower the daily limits while sign up is open to the public.

## Reminders

The server checks every minute, so reminders arrive with the site closed. This needs an always-on server. If your host pauses idle servers, set `CRON_SECRET` and have an outside scheduler send `POST /api/cron/tick` each minute with the header `x-cron-secret`.

- Students turn reminders on in **Settings > Notifications**, then use **Send a test**.
- On iPhone and iPad (iOS 16.4 or later), first add the site to the Home Screen.
- Browsers, battery saving and being offline can delay or block delivery.

## How decisions are made

| Done by ordinary code (predictable) | Done by AI (can be wrong) |
|---|---|
| Percentages, strong, weak and slipping subjects | Reading uploaded documents (the student checks marks before saving) |
| Topic priority scores and the timetable | Topic list, importance, reasons and materials |
| Quiz grading and the next step | Lessons and quiz questions, including the answer key |
| Progress charts and report figures | Interview, written summaries and tutor |

- Subject levels: 80% or more is Strong, 70% Good, 50% Average, below that Needs improvement. A drop of 5 points or more counts as slipping.
- Next step: below 50% or "not yet understood" gives a simpler lesson. 50% to 74% gives more practice. 75% or more moves on, unless the student asks for more practice.
- Past-paper evidence is only shown when papers are uploaded. The app does not hold verified official syllabus or exam data.

## Privacy and security

Included: scrypt password hashing, HTTP-only session cookies, cross-site request checks, a content security policy, sign-in rate limits, per-student record checks, upload type and size checks, server-only API keys, data download and account deletion. Uploaded files are not saved to disk.

Before opening it to the public:

- **Children's data.** Many students are minors. Laws such as India's DPDP Act, COPPA (US) and GDPR (EU and UK) can require *verifiable* parental consent and more. The sign-up tick box alone may not be enough. Get legal advice.
- Edit the privacy notice in `public/js/pages/landing.js` to name who runs the site and how to contact them.
- Email addresses are not verified. Password reset uses the recovery code shown at sign up. If a student loses both, there is no self-service reset. Add an email service if you need email verification or reset links.
- Back up the database regularly. Use your host's disk snapshots, or `sqlite3 studymentor.db ".backup backup.db"`. Copying only the `.db` file while the app runs can miss recent changes. Backups contain private records.
- The database is not separately encrypted, so limit who can access the server.
- This has not had an independent security audit.

## Folder guide

```
server/          backend: routes, planner, AI, reminders
public/          website: pages in js/pages, styles in css/app.css
test/            automated tests
render.yaml      Render deployment
Dockerfile       Docker deployment
```

To rename the site, search for `StudyMentor`. Colours are at the top of `public/css/app.css`.

The Lexend font is included under the SIL Open Font License (`public/fonts/LICENSE.txt`).
