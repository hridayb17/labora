// Labora server — serves the static frontend AND the account + data API.
//
//   POST /api/auth/signup   { email, password, name? } -> 201 { user }
//   POST /api/auth/login    { email, password }        -> 200 { user }
//   POST /api/auth/logout                               -> clears the session cookie
//   GET  /api/auth/me                                   -> 200 { user } or 401
//   DELETE /api/auth/account                            -> deletes the account + its data
//   GET  /api/data                                      -> 200 { data, updatedAt } or { data: null }
//   PUT  /api/data         { data }                     -> 200 { updatedAt }
//   GET  /api/health                                    -> 200 { ok, db }
//
// Auth: bcrypt password hashes (never plaintext), JWT in an HttpOnly
// SameSite=Lax cookie (Secure in production), 30-day sessions.
// No AI here — Lab AI stays "coming soon" in the frontend. Manual-to-Lab
// is live but rule-based (manuals.js): it extracts structure from an
// uploaded manual with deterministic rules and never generates AI text.
//
// Env vars:
//   PORT            — port to listen on (Render sets this; default 3000)
//   DATABASE_URL    — Postgres connection string (Render Postgres). If unset,
//                     a local SQLite file (labora.db) is used instead —
//                     for local dev/testing only, never for production.
//   JWT_SECRET      — REQUIRED in production (NODE_ENV=production). Render
//                     generates it (see render.yaml). In dev an ephemeral
//                     random secret is used and sessions do not survive restarts.
//   LABORA_DB_PATH  — optional SQLite file location (dev only).
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === 'production';

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (isProd) {
    console.error('FATAL: JWT_SECRET must be set in production (see render.yaml / README).');
    process.exit(1);
  }
  JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('[labora] JWT_SECRET not set — using an ephemeral dev secret. Sessions will not survive a restart.');
}

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.json({ limit: '1mb' }));

// ---- helpers -------------------------------------------------------------
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (_) { /* malformed cookie: ignore it */ }
    }
  });
  return out;
}

function issueSession(res, user) {
  const token = jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
  const attrs = ['labora_session=' + token, 'HttpOnly', 'Path=/', 'SameSite=Lax', 'Max-Age=' + 30 * 24 * 3600];
  if (isProd) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSession(res) {
  const attrs = ['labora_session=', 'HttpOnly', 'Path=/', 'SameSite=Lax', 'Max-Age=0'];
  if (isProd) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function auth(req, res, next) {
  const token = parseCookies(req).labora_session
    || (req.headers.authorization || '').replace(/^Bearer /i, '');
  if (!token) return res.status(401).json({ error: 'not logged in' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = { id: payload.sub, email: payload.email };
    next();
  } catch (e) {
    return res.status(401).json({ error: 'session expired — please log in again' });
  }
}

// Simple in-memory rate limit for auth endpoints (per IP, per endpoint).
// Entries are pruned on access and the map is capped, so it cannot grow
// without bound from distinct IPs.
const attempts = new Map();
function rateLimit(req, res, next) {
  const key = req.ip + ':' + req.path;
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (attempts.size > 10000) { const oldest = attempts.keys().next().value; attempts.delete(oldest); }
  if (list.length >= 30) return res.status(429).json({ error: 'Too many attempts — please wait a few minutes and try again.' });
  list.push(now);
  attempts.set(key, list);
  next();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function validEmail(e) { return typeof e === 'string' && EMAIL_RE.test(e.trim()); }
function cleanEmail(e) { return e.trim().toLowerCase(); }

// Only these top-level state keys are synced; anything else is dropped.
const SYNC_KEYS = ['xp', 'mode', 'notes', 'projects', 'profile', 'events', 'progress', 'updatedAt'];
function sanitiseState(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out = {};
  for (const k of SYNC_KEYS) if (k in input) out[k] = input[k];
  if (typeof out.xp !== 'number' || out.xp < 0) out.xp = 0;
  if (out.xp > 1000000) out.xp = 1000000; // absurd XP from a tampered client is capped
  if (!Array.isArray(out.notes)) out.notes = [];
  if (!Array.isArray(out.projects)) out.projects = [];
  if (!Array.isArray(out.events)) out.events = [];
  if (!out.profile || typeof out.profile !== 'object') out.profile = {};
  if (!out.progress || typeof out.progress !== 'object') out.progress = {};
  out.notes = out.notes.slice(0, 500);
  out.events = out.events.slice(0, 1000);
  out.projects = out.projects.slice(0, 200);
  if (JSON.stringify(out).length > 500 * 1024) return null; // >500 KB: refuse
  return out;
}

// ---- auth API ------------------------------------------------------------
app.post('/api/auth/signup', rateLimit, async (req, res) => {
  try {
    const { email, password, name } = req.body || {};
    if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (typeof password !== 'string' || password.length < 8)
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    if (name !== undefined && (typeof name !== 'string' || name.length > 100))
      return res.status(400).json({ error: 'Name must be 100 characters or fewer.' });
    const hash = await bcrypt.hash(password, 12);
    const user = await db.createUser(cleanEmail(email), hash, (name || '').trim());
    issueSession(res, user);
    res.status(201).json({ user });
  } catch (e) {
    if (e.code === 'DUPLICATE_EMAIL') return res.status(409).json({ error: 'An account with that email already exists — try logging in instead.' });
    console.error('signup error:', e);
    res.status(500).json({ error: 'Something went wrong creating your account. Please try again.' });
  }
});

app.post('/api/auth/login', rateLimit, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!validEmail(email) || typeof password !== 'string')
      return res.status(400).json({ error: 'Enter your email and password.' });
    const row = await db.findUserByEmail(cleanEmail(email));
    // Same generic message whether the email or the password is wrong.
    if (!row || !(await bcrypt.compare(password, row.password_hash)))
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    const user = { id: row.id, email: row.email, name: row.name || '', createdAt: row.created_at };
    issueSession(res, user);
    res.json({ user });
  } catch (e) {
    console.error('login error:', e);
    res.status(500).json({ error: 'Something went wrong logging in. Please try again.' });
  }
});

app.post('/api/auth/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

app.get('/api/auth/me', auth, async (req, res) => {
  const user = await db.findUserById(req.user.id);
  if (!user) { clearSession(res); return res.status(401).json({ error: 'account no longer exists' }); }
  res.json({ user });
});

app.delete('/api/auth/account', auth, async (req, res) => {
  await db.deleteUser(req.user.id);
  clearSession(res);
  res.json({ ok: true });
});

// ---- synced data API -----------------------------------------------------
app.get('/api/data', auth, async (req, res) => {
  const stored = await db.getUserData(req.user.id);
  res.json(stored ? { data: stored.data, updatedAt: stored.updatedAt } : { data: null, updatedAt: null });
});

app.put('/api/data', auth, async (req, res) => {
  const clean = sanitiseState(req.body && req.body.data);
  if (!clean) return res.status(400).json({ error: 'Invalid data — nothing was saved.' });
  const updatedAt = await db.saveUserData(req.user.id, clean);
  res.json({ updatedAt });
});

app.get('/api/health', (req, res) => res.json({ ok: true, db: db.dbKind() }));

// ---- courses API (My Courses) --------------------------------------------
// GET  /api/courses -> 200 { courses, updatedAt } or { courses: [], updatedAt: null }
// PUT  /api/courses { courses } -> 200 { updatedAt }
// Auth required. The course list is one JSON document per account
// (see db.getCourses/saveCourses — same one-row-per-user pattern as
// user_data). Progress is never stored: it is computed in the browser
// from the user's real recorded activity (see courses.js).
const COURSES_MAX = 50;
const COURSE_COLORS = ['#46E8B1', '#A28AFF', '#F3B96B', '#7ED957', '#6EC6FF', '#FF8A7A', '#E8B1FF', '#9AA5B1'];
function cleanCourses(input) {
  if (!Array.isArray(input) || input.length > COURSES_MAX) return null;
  const cleanStr = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const cleanArr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  const out = [];
  for (const c of input) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
    const name = cleanStr(c.name, 120);
    if (!name) return null;
    const id = cleanStr(c.id, 100);
    if (!id) return null;
    out.push({
      id,
      name,
      code: cleanStr(c.code, 40),
      color: COURSE_COLORS.indexOf(c.color) !== -1 ? c.color : COURSE_COLORS[0],
      description: cleanStr(c.description, 500),
      createdAt: cleanStr(c.createdAt, 40),
      updatedAt: cleanStr(c.updatedAt, 40),
      sessions: cleanArr(c.sessions, 52).filter((s) => s && typeof s === 'object').map((s) => ({
        id: cleanStr(s.id, 100),
        week: typeof s.week === 'number' && s.week > 0 ? Math.floor(s.week) : 1,
        title: cleanStr(s.title, 120),
        date: cleanStr(s.date, 10),
        time: cleanStr(s.time, 5),
        manualId: cleanStr(s.manualId, 100),
        labId: cleanStr(s.labId, 100),
        labTitle: cleanStr(s.labTitle, 120),
        notes: cleanStr(s.notes, 2000),
        eventId: cleanStr(s.eventId, 100),
      })).filter((s) => s.id && s.title),
      manualIds: cleanArr(c.manualIds, 100).filter((x) => typeof x === 'string').map((x) => x.slice(0, 100)),
      labs: cleanArr(c.labs, 100).filter((l) => l && typeof l === 'object').map((l) => ({
        id: cleanStr(l.id, 100), title: cleanStr(l.title, 120), sourceDoc: cleanStr(l.sourceDoc, 120),
        discipline: cleanStr(l.discipline, 40),
        preLabCount: typeof l.preLabCount === 'number' ? Math.floor(l.preLabCount) : 0,
        postLabCount: typeof l.postLabCount === 'number' ? Math.floor(l.postLabCount) : 0,
      })).filter((l) => l.id && l.title),
      references: cleanArr(c.references, 100).filter((r) => r && typeof r === 'object').map((r) => ({
        id: cleanStr(r.id, 100), title: cleanStr(r.title, 200), url: cleanStr(r.url, 500), note: cleanStr(r.note, 500),
      })).filter((r) => r.id && r.title),
      observations: cleanArr(c.observations, 200).filter((o) => o && typeof o === 'object').map((o) => ({
        id: cleanStr(o.id, 100), text: cleanStr(o.text, 2000), date: cleanStr(o.date, 40),
      })).filter((o) => o.id && o.text),
      results: cleanArr(c.results, 200).filter((r) => r && typeof r === 'object').map((r) => ({
        id: cleanStr(r.id, 100), title: cleanStr(r.title, 200), text: cleanStr(r.text, 4000), date: cleanStr(r.date, 40),
      })).filter((r) => r.id && r.title),
    });
  }
  if (JSON.stringify(out).length > 200 * 1024) return null; // >200 KB: refuse
  return out;
}
app.get('/api/courses', auth, async (req, res) => {
  try {
    const stored = await db.getCourses(req.user.id);
    res.json(stored ? { courses: stored.courses, updatedAt: stored.updatedAt } : { courses: [], updatedAt: null });
  } catch (e) {
    console.error('courses load error:', e);
    res.status(500).json({ error: 'Could not load your courses.' });
  }
});
app.put('/api/courses', auth, async (req, res) => {
  try {
    const clean = cleanCourses(req.body && req.body.courses);
    if (!clean) return res.status(400).json({ error: 'Invalid courses — nothing was saved.' });
    const updatedAt = await db.saveCourses(req.user.id, clean);
    res.json({ updatedAt });
  } catch (e) {
    console.error('courses save error:', e);
    res.status(500).json({ error: 'Could not save your courses.' });
  }
});

// ---- workflow API (pre-lab / post-lab) ---------------------------------
// GET  /api/workflow -> 200 { records, updatedAt } or { records: [], updatedAt: null }
// PUT  /api/workflow { records } -> 200 { updatedAt }
// Auth required. One JSON document per account (same one-row-per-user
// pattern as courses). Records hold the student's own checklist state,
// real observations, measurements and report drafts — nothing generated.
// Observation photos are stored as data URLs inside the record; each
// is capped, and the whole document is capped, so one account cannot
// grow the table without bound.
const WORKFLOW_MAX_RECORDS = 100;
const WORKFLOW_MAX_IMAGE_CHARS = 220000;
function cleanWorkflow(input) {
  if (!Array.isArray(input) || input.length > WORKFLOW_MAX_RECORDS) return null;
  const cleanStr = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const cleanArr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  const boolMap = (v) => {
    const out = {};
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const k of Object.keys(v)) if (v[k] === true) out[cleanStr(k, 40)] = true;
    }
    return out;
  };
  const out = [];
  for (const r of input) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
    const labId = cleanStr(r.labId, 100);
    if (!labId) return null;
    const quiz = (q) => (q && typeof q === 'object' && typeof q.score === 'number' && typeof q.max === 'number' && q.max > 0)
      ? { score: Math.max(0, Math.min(q.max, Math.floor(q.score))), max: Math.floor(q.max), date: cleanStr(q.date, 40) }
      : null;
    const rec = {
      labId,
      labTitle: cleanStr(r.labTitle, 120) || 'Untitled lab',
      courseId: cleanStr(r.courseId, 100),
      manualId: cleanStr(r.manualId, 100),
      pre: boolMap(r.pre),
      post: boolMap(r.post),
      quiz: { pre: r.quiz ? quiz(r.quiz.pre) : null, post: r.quiz ? quiz(r.quiz.post) : null },
      observations: cleanArr(r.observations, 100).filter((o) => o && typeof o === 'object' && cleanStr(o.text, 4000)).map((o) => ({
        id: cleanStr(o.id, 100), text: cleanStr(o.text, 4000), at: cleanStr(o.at, 40),
        history: cleanArr(o.history, 20).filter((h) => h && cleanStr(h.text, 4000)).map((h) => ({ text: cleanStr(h.text, 4000), at: cleanStr(h.at, 40) })),
      })).filter((o) => o.id && o.text),
      images: cleanArr(r.images, 4).filter((im) => {
        // An image entry with a data URL that is not an image, or is
        // over the cap, rejects the whole save (return null below) —
        // silently dropping a student's photo would be worse than
        // an error they can act on. Entries without a data URL at
        // all are just dropped.
        if (im && typeof im.dataUrl === 'string') {
          if (im.dataUrl.indexOf('data:image/') !== 0 || im.dataUrl.length > WORKFLOW_MAX_IMAGE_CHARS) { r._badImage = true; return false; }
          return true;
        }
        return false;
      }).map((im) => ({
        id: cleanStr(im.id, 100), name: cleanStr(im.name, 120) || 'observation photo', dataUrl: im.dataUrl, at: cleanStr(im.at, 40),
      })).filter((im) => im.id),
      measurements: cleanArr(r.measurements, 100).filter((m) => m && typeof m === 'object' && cleanStr(m.label, 120)).map((m) => ({
        id: cleanStr(m.id, 100), label: cleanStr(m.label, 120),
        value: (typeof m.value === 'number' && isFinite(m.value)) ? m.value : null,
        unit: cleanStr(m.unit, 40), kind: m.kind === 'expected' ? 'expected' : 'actual', at: cleanStr(m.at, 40),
        history: cleanArr(m.history, 20).filter((h) => h && typeof h === 'object').map((h) => ({
          label: cleanStr(h.label, 120),
          value: (typeof h.value === 'number' && isFinite(h.value)) ? h.value : null,
          unit: cleanStr(h.unit, 40), kind: h.kind === 'expected' ? 'expected' : 'actual', at: cleanStr(h.at, 40),
        })),
      })).filter((m) => m.id && m.label),
      report: (r.report && typeof r.report === 'object')
        ? { checks: boolMap(r.report.checks), draft: cleanStr(r.report.draft, 20000) }
        : { checks: {}, draft: '' },
      createdAt: cleanStr(r.createdAt, 40),
      updatedAt: cleanStr(r.updatedAt, 40),
    };
    if (r._badImage) return null;
    out.push(rec);
  }
  if (JSON.stringify(out).length > 500 * 1024) return null; // >500 KB: refuse
  return out;
}
app.get('/api/workflow', auth, async (req, res) => {
  try {
    const stored = await db.getWorkflow(req.user.id);
    res.json(stored ? { records: stored.records, updatedAt: stored.updatedAt } : { records: [], updatedAt: null });
  } catch (e) {
    console.error('workflow load error:', e);
    res.status(500).json({ error: 'Could not load your pre/post-lab workflow.' });
  }
});
app.put('/api/workflow', auth, async (req, res) => {
  try {
    const clean = cleanWorkflow(req.body && req.body.records);
    if (!clean) return res.status(400).json({ error: 'Invalid workflow — nothing was saved.' });
    const updatedAt = await db.saveWorkflow(req.user.id, clean);
    res.json({ updatedAt });
  } catch (e) {
    console.error('workflow save error:', e);
    res.status(500).json({ error: 'Could not save your pre/post-lab workflow.' });
  }
});

// ---- custom labs API (Lab Builder) ---------------------------------------
// GET  /api/custom-labs -> 200 { labs, updatedAt } or { labs: [], updatedAt: null }
// PUT  /api/custom-labs { labs } -> 200 { updatedAt }
// Auth required. One JSON document per account (same one-row-per-user
// pattern as courses). Labs are the student's own content: equipment
// must be a simulated instrument from the registry (conceptual-only
// instruments are dropped, never stored as simulated equipment), steps
// must name equipment on the bench, and samples must be one of the
// defined samples for that instrument (see builder.js).
const CUSTOM_LABS_MAX = 50;
const CUSTOM_LAB_DEPARTMENTS = ['Molecular Biology', 'Microbiology', 'Biochemistry', 'Cell Biology', 'Genetics', 'Biotechnology', 'Organic Chemistry', 'Analytical Chemistry', 'Bioinformatics', 'Environmental Science', 'Food Science'];
const CUSTOM_LAB_SIMULATED = ['microscope', 'pipette', 'spectro', 'titration', 'gel', 'chrom', 'enzyme', 'centrifuge', 'pcr', 'phmeter', 'balance', 'distillation', 'dnaviewer', 'gram-stain', 'vortex', 'water-bath'];
const CUSTOM_LAB_SAMPLES = {
  microscope: ['cheek', 'onion', 'elodea', 'gram'],
  pipette: ['water', 'dna', 'buffer'],
  spectro: ['blank', 'dna-unknown', 'bsa'],
  titration: ['hcl-naoh'],
  gel: ['ladder', 'digest', 'pcr-product'],
  chrom: ['caffeine', 'acetaminophen', 'aspirin', 'ibuprofen'],
  enzyme: ['substrate'],
  centrifuge: ['cells', 'dna-pellet'],
  pcr: ['template', 'notemplate'],
  phmeter: ['vinegar', 'lemon', 'orange', 'milk', 'water', 'bakingSoda', 'soap'],
  balance: ['boat', 'nacl', 'paper', 'beaker', 'glucose'],
  distillation: ['ethanol-water'],
  dnaviewer: ['example'],
  'gram-stain': ['unknown'],
  vortex: ['tube'],
  'water-bath': ['tubes'],
};
function cleanCustomLabs(input) {
  if (!Array.isArray(input) || input.length > CUSTOM_LABS_MAX) return null;
  const cleanStr = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const cleanArr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  const out = [];
  for (const l of input) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) return null;
    const name = cleanStr(l.name, 120);
    const id = cleanStr(l.id, 100);
    if (!name || !id) return null;
    const equipment = cleanArr(l.equipment, 16)
      .filter((x) => typeof x === 'string' && CUSTOM_LAB_SIMULATED.indexOf(x) !== -1)
      .filter((x, i, a) => a.indexOf(x) === i);
    const samples = {};
    if (l.samples && typeof l.samples === 'object' && !Array.isArray(l.samples)) {
      for (const k of Object.keys(l.samples)) {
        if (equipment.indexOf(k) === -1) continue;
        const want = cleanStr(l.samples[k], 100);
        if ((CUSTOM_LAB_SAMPLES[k] || []).indexOf(want) !== -1) samples[k] = want;
      }
    }
    out.push({
      id,
      name,
      description: cleanStr(l.description, 2000),
      department: CUSTOM_LAB_DEPARTMENTS.indexOf(l.department) !== -1 ? l.department : 'Molecular Biology',
      equipment,
      samples,
      objectives: cleanArr(l.objectives, 20).filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, 300)).filter(Boolean),
      checkpoints: cleanArr(l.checkpoints, 20).filter((c) => c && typeof c === 'object').map((c) => ({
        q: cleanStr(c.q, 500), a: cleanStr(c.a, 500),
      })).filter((c) => c.q && c.a),
      steps: cleanArr(l.steps, 50).filter((s) => s && typeof s === 'object').map((s) => ({
        instrumentId: cleanStr(s.instrumentId, 100), action: cleanStr(s.action, 500), expected: cleanStr(s.expected, 500),
      })).filter((s) => equipment.indexOf(s.instrumentId) !== -1 && s.action && s.expected),
      createdAt: cleanStr(l.createdAt, 40),
      updatedAt: cleanStr(l.updatedAt, 40),
    });
  }
  if (JSON.stringify(out).length > 200 * 1024) return null; // >200 KB: refuse
  return out;
}
app.get('/api/custom-labs', auth, async (req, res) => {
  try {
    const stored = await db.getCustomLabs(req.user.id);
    res.json(stored ? { labs: stored.labs, updatedAt: stored.updatedAt } : { labs: [], updatedAt: null });
  } catch (e) {
    console.error('custom labs load error:', e);
    res.status(500).json({ error: 'Could not load your custom labs.' });
  }
});
app.put('/api/custom-labs', auth, async (req, res) => {
  try {
    const clean = cleanCustomLabs(req.body && req.body.labs);
    if (!clean) return res.status(400).json({ error: 'Invalid custom labs — nothing was saved.' });
    const updatedAt = await db.saveCustomLabs(req.user.id, clean);
    res.json({ updatedAt });
  } catch (e) {
    console.error('custom labs save error:', e);
    res.status(500).json({ error: 'Could not save your custom labs.' });
  }
});

// ---- documents API (Manual-to-Lab) --------------------------------------
// GET    /api/documents       -> { documents: [...] } (metadata + text)
// POST   /api/documents       { document: { id?, name, size, type, pages, text } }
// DELETE /api/documents/:id
// Total cap 2 MB per account; 500 KB extracted text per document.
const DOCS_MAX_TOTAL = 2 * 1024 * 1024;
const DOCS_MAX_TEXT = 500 * 1024;
function cleanDocument(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 200) : '';
  const text = typeof input.text === 'string' ? input.text : '';
  if (!name || !text.trim()) return null;
  if (text.length > DOCS_MAX_TEXT) return null;
  const size = typeof input.size === 'number' && input.size >= 0 ? Math.floor(input.size) : text.length;
  return {
    id: typeof input.id === 'string' && input.id.length <= 100 ? input.id : undefined,
    name, size, type: typeof input.type === 'string' ? input.type.slice(0, 100) : '',
    pages: typeof input.pages === 'number' && input.pages > 0 ? Math.floor(input.pages) : null,
    text,
  };
}
app.get('/api/documents', auth, async (req, res) => {
  try {
    const documents = await db.listDocuments(req.user.id);
    res.json({ documents });
  } catch (e) {
    console.error('documents list error:', e);
    res.status(500).json({ error: 'Could not load your documents.' });
  }
});
app.post('/api/documents', auth, async (req, res) => {
  try {
    const clean = cleanDocument(req.body && req.body.document);
    if (!clean) return res.status(400).json({ error: 'Invalid document — a name and extracted text are required, and text is capped at 500 KB.' });
    const used = await db.documentsTotalBytes(req.user.id);
    if (used + clean.size > DOCS_MAX_TOTAL)
      return res.status(413).json({ error: 'That would take you over the 2 MB document limit for your account. Delete an old document first.' });
    const document = await db.saveDocument(req.user.id, clean);
    res.status(201).json({ document });
  } catch (e) {
    console.error('documents save error:', e);
    res.status(500).json({ error: 'Could not save that document.' });
  }
});
app.delete('/api/documents/:id', auth, async (req, res) => {
  try {
    const ok = await db.deleteDocument(req.user.id, req.params.id);
    if (!ok) return res.status(404).json({ error: 'Document not found.' });
    res.json({ ok: true });
  } catch (e) {
    console.error('documents delete error:', e);
    res.status(500).json({ error: 'Could not delete that document.' });
  }
});

// ---- static frontend -----------------------------------------------------
// SECURITY: never serve the whole directory. An earlier version used
// express.static(__dirname), which publicly exposed server.js, db.js,
// package.json and — worst of all — labora.db (the SQLite file holding
// bcrypt password hashes). Only the named public frontend files are served.
// Anything else that looks like a file gets a 404; other GETs get the app.
const PUBLIC_FILES = new Set([
  'index.html', 'styles.css', 'core.js', 'auth.js', 'playlab.js',
  'instruments.js', 'experiments.js', 'analyze.js', 'results.js', 'daily.js', 'work.js',
  'registry.js', 'manuals.js', 'exams.js', 'courses.js', 'workflow.js',
  'concepts.js', 'builder.js', 'radar.js', 'skills.js',
  'sitemap.xml', 'robots.txt',
]);
// Vendored browser builds (copied from the npm packages listed in
// package.json: pdfjs-dist + mammoth + xlsx) and the sample manual. Only the
// named files are served — nothing else under vendor/ or samples/.
const VENDOR_FILES = new Set(['pdf.min.js', 'pdf.worker.min.js', 'mammoth.browser.min.js', 'xlsx.full.min.js']);
const SAMPLE_FILES = new Set(['sample-mbg-manual.txt', 'sample-micr-growth-curve.txt']);
app.get('/', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, 'index.html')); });
app.get('/vendor/:file', (req, res, next) => {
  if (VENDOR_FILES.has(req.params.file)) { res.setHeader('Cache-Control', 'no-cache'); return res.sendFile(path.join(__dirname, 'vendor', req.params.file)); }
  next();
});
app.get('/samples/:file', (req, res, next) => {
  if (SAMPLE_FILES.has(req.params.file)) { res.setHeader('Cache-Control', 'no-cache'); return res.sendFile(path.join(__dirname, 'samples', req.params.file)); }
  next();
});
app.get('/:file', (req, res, next) => {
  if (PUBLIC_FILES.has(req.params.file)) { res.setHeader('Cache-Control', 'no-cache'); return res.sendFile(path.join(__dirname, req.params.file)); }
  next();
});
app.use((req, res) => {
  if (req.path.startsWith('/api/') || req.method !== 'GET') return res.status(404).json({ error: 'not found' });
  if (req.path.includes('.')) return res.status(404).json({ error: 'not found' }); // e.g. /server.js must not serve the app either
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Data too large.' });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Server error.' });
});

db.initDb()
  .then((kind) => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Labora running on port ${PORT} (database: ${kind})`);
    });
  })
  .catch((e) => {
    console.error('Failed to start database:', e);
    process.exit(1);
  });
