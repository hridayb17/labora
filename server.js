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
// No AI here — Lab AI / Manual-to-Lab stay "coming soon" in the frontend.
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

// ---- static frontend -----------------------------------------------------
// SECURITY: never serve the whole directory. An earlier version used
// express.static(__dirname), which publicly exposed server.js, db.js,
// package.json and — worst of all — labora.db (the SQLite file holding
// bcrypt password hashes). Only the named public frontend files are served.
// Anything else that looks like a file gets a 404; other GETs get the app.
const PUBLIC_FILES = new Set([
  'index.html', 'styles.css', 'core.js', 'auth.js', 'playlab.js',
  'instruments.js', 'experiments.js', 'analyze.js', 'daily.js', 'work.js',
  'sitemap.xml', 'robots.txt',
]);
app.get('/', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, 'index.html')); });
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
