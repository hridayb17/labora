# Labora — standalone site with accounts (v1.1)

Labora is a virtual laboratory for life-science students: guided experiments,
simulated instruments, drag-and-drop Play Lab games, a gel scanner, an
in-browser R lab, a calendar, notebook, projects and profile — all in one
single-page app.

This is **v1.1, with a real account system and a small Node backend**
(`server.js`). There is still no Lab AI — see below.

## Accounts — how they work

- **Sign up / log in / log out** from the "Log in / Sign up" button in the
  top bar (email + password, minimum 8 characters). The header shows
  "Logged in as …" when you are signed in, and the Account panel has log
  out and delete-account.
- **Passwords are never stored in plain text.** They are hashed with bcrypt
  (12 rounds). Sessions are JWTs in an HttpOnly, SameSite=Lax cookie
  (Secure in production), valid for 30 days. The JWT secret is **not** in
  this repo — Render generates it (`JWT_SECRET` in `render.yaml`), and the
  server refuses to start in production without one.
- **What syncs when you are logged in:** Profile, XP/levels, Notebook
  entries, Calendar sessions and Projects — the same state that used to
  live only in localStorage. Every local save is pushed to the server
  (debounced ~1 second).
- **Merge rule (documented): server wins on conflict.** When you log in on
  a device, the server copy replaces that browser's local copy — so your
  data follows you across devices. One exception: if the server has never
  had data for your account and that browser does have data, the local
  copy is uploaded once instead of being wiped.
- **Logged out / offline:** everything still works from localStorage in
  that browser only (the v1 behaviour). A failed sync never blocks saving
  locally; it retries on the next save or login.
- **What is stored per account:** email, bcrypt password hash, display
  name, and one JSON blob of the app state listed above (capped at 500 KB;
  max 500 notes, 1,000 calendar events, 200 projects). No tracking, no
  analytics, no fake/demo accounts.
- **Deleting your account** (Account panel) permanently deletes the account
  and all synced data from the server. A copy stays in that browser's
  localStorage.

## What is NOT in v1.1

- **No Lab AI.** It says "coming soon" in the app. It needs an AI API key
  and will be added after launch, rather than faked. Manual-to-Lab is live
  (Phase 1): it is rule-based, not AI — it extracts structure from an
  uploaded manual (PDF/DOCX/TXT) and builds a virtual lab from Labora's
  instrument registry only. No AI key is needed for it.

## Local preview

```bash
npm install
npm start          # serves the app + API on http://localhost:3000
```

Locally, with no `DATABASE_URL` set, the server uses a local SQLite file
(`labora.db`, git-ignored) — no Postgres needed for development. Copy
`.env.example` to `.env` to set `PORT`, `JWT_SECRET` or a Postgres
`DATABASE_URL` for local testing. Never commit `.env`.

Test the account flow locally (from a second terminal, with the server running):

```bash
# sign up (201), then save some data, log out, log in from a fresh cookie
# jar (simulating another device) and confirm the data comes back:
curl -c jar1.txt -X POST localhost:3000/api/auth/signup \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"at-least-8-chars","name":"Your Name"}'
curl -b jar1.txt -X PUT localhost:3000/api/data \
  -H 'Content-Type: application/json' \
  -d '{"data":{"xp":50,"notes":[{"title":"test","body":"hi"}],"events":[],"projects":[],"profile":{},"progress":{}}}'
curl -b jar1.txt -X POST localhost:3000/api/auth/logout
curl -c jar2.txt -X POST localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"at-least-8-chars"}'
curl -b jar2.txt localhost:3000/api/data   # should show xp 50 + the note
```

## Virtual Practical Exams + rule-based assessments (Phase 2, part 2)

- **Four modes** (Learn → Practical Exams & Practice Assessments, and from a
  generated lab's page): Guided Practice (help throughout), Independent
  Practice (hints on request), Practical Exam (no hints, feedback at the
  end), Timed Challenge (adjustable 5–120 min countdown, auto-submit).
  Ten assessable topics (equipment identification, instrument selection,
  measurement, calculations, concepts, graphs, controls, recognising
  mistakes, results, safety) and ten question types (multiple-choice,
  multiple-select with partial credit, true/false, short-answer with
  keyword checking, calculation, diagram labelling, graph interpretation,
  molecular-visualisation links into Molecular View 2.0, practical
  exercises in the Virtual Lab, reasoning).
- **Rule-based, not AI.** Assessments are generated deterministically from
  the student's own uploaded manual (extracted concepts, equipment, steps,
  calculations, safety, controls — same manual + same settings = same
  questions) plus Labora's validated question bank. Manual-derived answers
  are sentences copied verbatim from the manual or numbers used with the
  manual's own formula. Every assessment is labelled practice — never
  claimed to be real exam questions.
- **Reports** show the score, every question with its explanation,
  strengths, areas needing revision, instrument-specific progress,
  calculation performance, recurring misunderstandings (wrong answers
  tracked by concept across attempts) and recommended practice activities
  with deep links. Results are saved to the Notebook and to
  `state.progress` (history + misunderstandings). XP is fixed for
  completion (Practical Exam / Timed +10, Guided / Independent +5, once
  per mode per day) — never proportional to the score.
- **Not certification.** The exam page and every report state plainly that
  virtual performance is NOT accredited certification or proof of physical
  lab competency.

## Pre-lab / post-lab workflow (Phase 2, part 4)

- **One workflow per lab** (Pre/Post-lab page, linked from Manual-to-Lab,
  My Courses weekly sessions, and the Home "Prepare for Your Next Lab"
  card). Before the physical lab: an 8-step checklist — manual,
  objectives, theory, instruments to explore (deep links into the Virtual
  Lab), the generated virtual lab, calculation practice (Toolkit links),
  the pre-lab quiz, and review of difficult concepts (from the manual
  plus the student's own past wrong answers). After the physical lab:
  real observations (text), observation photos (up to 4 per lab, each
  under ~150 KB, resized in the browser first), real measurements
  (labelled values with units), actual-vs-expected comparison, a graph
  drawn only from the student's own numbers, data-analysis links (Gel
  Scan / R Code Lab / Toolkit), deterministic error-source guidance,
  mechanisms review (Molecular View links), a lab-report helper
  (structure + checklist; the student writes the report themselves),
  and the post-lab assessment.
- **Real vs simulated, everywhere.** Anything recorded after the physical
  lab is labelled "Your real result"; virtual-lab output is labelled
  "Simulated result". The two are never mixed. Empty fields stay empty
  ("not recorded") — nothing is invented, and no graph exists without
  student-entered numbers. Differences in the comparison table are
  computed only from numbers the student entered (expected + actual
  with the same label); the A260/A280 ratio is derived only when the
  student entered both absorbances.
- **Never overwrite.** Editing an observation or a measurement keeps the
  previous value in a revision history list with a timestamp.
- **Quiz completion is recorded** (the gap part 3 left open): finishing a
  pre/post-lab quiz in Manual-to-Lab stores the score on the workflow
  record, ticks the matching checklist step, and feeds My Courses
  progress (pre/post-lab quiz counts per course).
- **"Prepare for Your Next Lab"** picks the next upcoming session from
  course weekly sessions and calendar events (past sessions ignored)
  and recommends its manual, instruments, quizzes and concepts — from
  the lab's own spec only when that spec is open in Manual-to-Lab, and
  honestly saying so when it is not.
- **Storage:** per-account via `GET`/`PUT /api/workflow` when logged in,
  localStorage (`labora-workflow-v1`) when signed out — same server-wins
  pattern as My Courses. No AI: quizzes, concepts and links come from
  the lab's own spec or the student's own recorded activity, and error
  sources are a fixed list per technique, labelled as general
  educational guidance, never a diagnosis of the student's data.

## Deploy

### 1. Push to GitHub

Create a repo named `labora` under the `hridayb17` account
(https://github.com/hridayb17), then push this folder:

```bash
git init
git add .
git commit -m "Labora v1.1 — standalone site with accounts"
git branch -M main
git remote add origin https://github.com/hridayb17/labora.git
git push -u origin main
```

(`node_modules/`, `labora.db` and `.env` are git-ignored — do not commit them.)

### 2. Create the Render Web Service + Postgres

1. In Render: **New → Web Service**, or use the **Blueprint** from
   `render.yaml` in this repo (New → Blueprint → connect the repo).
2. `render.yaml` already declares both pieces:
   - **Web Service `labora`** (Node, `npm install`, start `node server.js`).
   - **Postgres `labora-db`** (free plan in the file — if Render no longer
     offers a free Postgres, pick the Starter plan, ~$6/mo).
   - Env vars: `DATABASE_URL` (from the database), `JWT_SECRET`
     (generated by Render — never copy a real secret into the repo),
     `NODE_ENV=production`.
3. Deploy and check the service logs say `Labora running on port … (database: postgres)`.

### 3. Add the custom domain

1. In Render, open the new service → **Settings → Custom Domains** → add
   `trylabora.com`.
2. Render will show a target hostname (e.g. `labora.onrender.com`).
3. In Porkbun (where trylabora.com is registered), add a **CNAME** record:
   host `@` (or as Porkbun labels the root) pointing to that Render hostname.
   If Porkbun will not allow a CNAME at the root, use the ALIAS/ANAME option
   if offered, or point `www` at Render and redirect the root to `www`.
4. Wait for DNS to propagate and for Render to issue the free SSL
   certificate — this can take minutes to a few hours. The site is live at
   https://trylabora.com/ once the certificate shows as issued.

### 4. SEO

- `sitemap.xml` lists only `https://trylabora.com/`. That is correct: the
  app is a single-page app, so there is one real URL; the sections (Calendar,
  Notebook, Play Lab, …) are in-page views, not separate pages.
- `robots.txt` allows all crawling and points to the sitemap.
- Submit the sitemap in Google Search Console:
  https://search.google.com/search-console → add property `trylabora.com`
  → Sitemaps → enter `sitemap.xml`.

## Files in this repo

| File | What it is |
| --- | --- |
| `index.html` | App shell and section containers (+ account button/modal) |
| `styles.css` | Styling (+ account/modal styles) |
| `core.js` | Shared state, persistence, navigation, XP, drag helpers (+ `applyServerState`) |
| `auth.js` | Accounts UI + sync (sign up/login/logout, server-wins merge, local fallback) |
| `server.js` | Node/Express backend: static frontend + `/api/auth`, `/api/data`, `/api/health` |
| `db.js` | Data layer: Postgres when `DATABASE_URL` is set, local SQLite otherwise |
| `playlab.js` | Play Lab: 15 drag-and-drop games |
| `instruments.js` | Virtual Lab: 13 simulated instruments |
| `builder.js` | Lab Builder: build your own virtual lab from the registry (per-account sync via `/api/custom-labs`) |
| `experiments.js` | Guided experiments: 10 experiments |
| `analyze.js` | Gel Scan, R Code Lab, Toolkit, Molecular View, quiz |
| `manuals.js` | Manual-to-Lab: uploads, rule-based extraction, validated spec, guided session |
| `exams.js` | Virtual Practical Exams + rule-based personalised assessments |
| `courses.js` | My Courses: course workspaces, weekly sessions, progress from recorded activity |
| `workflow.js` | Pre-lab / post-lab workflow per lab + "Prepare for Your Next Lab" |
| `daily.js` | Everyday features: Daily Lab Challenge, Concept of the Day, Quick Drills |
| `work.js` | "My work" modules: Calendar, Notebook, Projects, Profile (+ Home "Next up") |
| `package.json` | Dependencies (`express`, `bcryptjs`, `jsonwebtoken`, `pg`) + `start` script |
| `package-lock.json` | Locked dependency versions (commit this) |
| `render.yaml` | Render Web Service + Postgres declaration |
| `.env.example` | Env vars for local dev (copy to `.env`, never commit it) |
| `.gitignore` | Ignores `node_modules/`, `labora.db`, `.env` |
| `sitemap.xml` | Single-URL sitemap for the single-page app |
| `robots.txt` | Crawl rules + sitemap pointer |
