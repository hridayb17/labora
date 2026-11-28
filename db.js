// Labora data layer — users + per-account synced state.
//
// Two backends, same API:
//   * Postgres when DATABASE_URL is set (what Render uses in production).
//   * Local SQLite file (node:sqlite, built into Node 24) when it is not
//     set — for local development / testing without a Postgres server.
// The SQLite file (labora.db) is git-ignored and never deployed.
//
// Tables:
//   users(id TEXT PK, email TEXT UNIQUE, password_hash TEXT, name TEXT, created_at)
//   user_data(user_id TEXT PK -> users, data JSON, updated_at)
// Passwords are only ever stored as bcrypt hashes (see server.js).
const crypto = require('crypto');

let kind = null;      // 'postgres' | 'sqlite'
let pool = null;      // pg Pool (postgres only)
let sqlite = null;    // node:sqlite DatabaseSync (sqlite only)

async function initDb() {
  if (process.env.DATABASE_URL) {
    kind = 'postgres';
    const { Pool } = require('pg');
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false },
      max: 5,
    });
    // Without this, an idle-client error crashes the process.
    pool.on('error', (e) => console.error('Postgres pool error:', e));
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS user_data (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`);
  } else {
    kind = 'sqlite';
    const { DatabaseSync } = require('node:sqlite');
    const path = process.env.LABORA_DB_PATH || require('path').join(__dirname, 'labora.db');
    sqlite = new DatabaseSync(path);
    // Foreign keys are OFF by default in SQLite: without this, deleting a
    // user left their user_data row behind as an orphan (CASCADE did nothing).
    sqlite.exec('PRAGMA foreign_keys = ON');
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS user_data (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`);
  }
  return kind;
}

function dbKind() { return kind; }

function publicUser(row) {
  if (!row) return null;
  return { id: row.id, email: row.email, name: row.name || '', createdAt: row.created_at };
}

async function createUser(email, passwordHash, name) {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  if (kind === 'postgres') {
    try {
      const r = await pool.query(
        'INSERT INTO users (id, email, password_hash, name) VALUES ($1, $2, $3, $4) RETURNING id, email, name, created_at',
        [id, email, passwordHash, name || '']
      );
      return publicUser(r.rows[0]);
    } catch (e) {
      if (e.code === '23505') { const err = new Error('email already registered'); err.code = 'DUPLICATE_EMAIL'; throw err; }
      throw e;
    }
  }
  try {
    sqlite.prepare('INSERT INTO users (id, email, password_hash, name, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, email, passwordHash, name || '', createdAt);
  } catch (e) {
    if (String(e.message).includes('UNIQUE constraint failed')) { const err = new Error('email already registered'); err.code = 'DUPLICATE_EMAIL'; throw err; }
    throw e;
  }
  return { id, email, name: name || '', createdAt };
}

async function findUserByEmail(email) {
  if (kind === 'postgres') {
    const r = await pool.query('SELECT id, email, password_hash, name, created_at FROM users WHERE email = $1', [email]);
    return r.rows[0] || null;
  }
  return sqlite.prepare('SELECT id, email, password_hash, name, created_at FROM users WHERE email = ?').get(email) || null;
}

async function findUserById(id) {
  if (kind === 'postgres') {
    const r = await pool.query('SELECT id, email, name, created_at FROM users WHERE id = $1', [id]);
    return publicUser(r.rows[0]);
  }
  const row = sqlite.prepare('SELECT id, email, name, created_at FROM users WHERE id = ?').get(id);
  return publicUser(row);
}

// Returns { data, updatedAt } or null when the account has never synced.
async function getUserData(userId) {
  if (kind === 'postgres') {
    const r = await pool.query('SELECT data, updated_at FROM user_data WHERE user_id = $1', [userId]);
    if (!r.rows.length) return null;
    return { data: r.rows[0].data, updatedAt: new Date(r.rows[0].updated_at).getTime() };
  }
  const row = sqlite.prepare('SELECT data, updated_at FROM user_data WHERE user_id = ?').get(userId);
  if (!row) return null;
  return { data: JSON.parse(row.data), updatedAt: new Date(row.updated_at).getTime() };
}

async function saveUserData(userId, data) {
  const updatedAt = new Date().toISOString();
  if (kind === 'postgres') {
    await pool.query(
      `INSERT INTO user_data (user_id, data, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      [userId, JSON.stringify(data)]
    );
  } else {
    sqlite.prepare(
      `INSERT INTO user_data (user_id, data, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
    ).run(userId, JSON.stringify(data), updatedAt);
  }
  return new Date(updatedAt).getTime();
}

async function deleteUser(userId) {
  if (kind === 'postgres') {
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
  } else {
    sqlite.prepare('DELETE FROM users WHERE id = ?').run(userId);
  }
}

module.exports = { initDb, dbKind, createUser, findUserByEmail, findUserById, getUserData, saveUserData, deleteUser };
