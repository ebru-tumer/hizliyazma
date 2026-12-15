// Veritabanı: DATABASE_URL varsa Postgres (kalıcı), yoksa yerel SQLite dosyası.
let impl;

async function init() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false },
    });
    await pool.query(`CREATE TABLE IF NOT EXISTS results (
      id SERIAL PRIMARY KEY,
      mode TEXT NOT NULL,
      username TEXT NOT NULL,
      dbk INT NOT NULL,
      correct INT NOT NULL,
      wrong INT NOT NULL,
      error_rate REAL NOT NULL,
      keystrokes INT NOT NULL,
      room_code TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS results_mode_dbk ON results (mode, dbk DESC)');
    impl = {
      kind: 'postgres',
      async insert(r) {
        await pool.query(
          'INSERT INTO results (mode, username, dbk, correct, wrong, error_rate, keystrokes, room_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [r.mode, r.username, r.dbk, r.correct, r.wrong, r.errorRate, r.keystrokes, r.roomCode || null]
        );
      },
      async top(mode, limit) {
        const { rows } = await pool.query(
          `SELECT username, dbk, correct, wrong, error_rate AS "errorRate", keystrokes, created_at AS "createdAt"
           FROM results WHERE mode = $1 ORDER BY dbk DESC, error_rate ASC, created_at ASC LIMIT $2`,
          [mode, limit]
        );
        return rows;
      },
    };
  } else {
    const Database = require('better-sqlite3');
    const path = require('path');
    const db = new Database(process.env.SQLITE_PATH || path.join(__dirname, 'data.db'));
    db.exec(`CREATE TABLE IF NOT EXISTS results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mode TEXT NOT NULL,
      username TEXT NOT NULL,
      dbk INTEGER NOT NULL,
      correct INTEGER NOT NULL,
      wrong INTEGER NOT NULL,
      error_rate REAL NOT NULL,
      keystrokes INTEGER NOT NULL,
      room_code TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS results_mode_dbk ON results (mode, dbk DESC);`);
    const ins = db.prepare(
      'INSERT INTO results (mode, username, dbk, correct, wrong, error_rate, keystrokes, room_code) VALUES (?,?,?,?,?,?,?,?)'
    );
    const sel = db.prepare(
      `SELECT username, dbk, correct, wrong, error_rate AS errorRate, keystrokes, created_at AS createdAt
       FROM results WHERE mode = ? ORDER BY dbk DESC, error_rate ASC, created_at ASC LIMIT ?`
    );
    impl = {
      kind: 'sqlite',
      async insert(r) {
        ins.run(r.mode, r.username, r.dbk, r.correct, r.wrong, r.errorRate, r.keystrokes, r.roomCode || null);
      },
      async top(mode, limit) {
        return sel.all(mode, limit);
      },
    };
  }
  console.log('Veritabanı:', impl.kind);
}

const MAX_ROWS = 5000;
const keyOf = (name) => name.toLocaleLowerCase('tr');
// sqlite "2026-12-15 17:46:50" (UTC) ve pg Date değerlerini ISO metne çevirir
function iso(v) {
  if (v instanceof Date) return v.toISOString();
  const s = String(v);
  return s.includes('T') ? s : s.replace(' ', 'T') + 'Z';
}

// Her kullanıcının en iyi sonucu + oyun sayısı + ortalama DBK (büyük/küçük harf fark etmez).
async function leaderboard(mode, limit = 50) {
  const rows = await impl.top(mode, MAX_ROWS); // en iyiden başlayarak
  const byUser = new Map();
  for (const r of rows) {
    const k = keyOf(r.username);
    let u = byUser.get(k);
    if (!u) {
      u = { ...r, createdAt: iso(r.createdAt), games: 0, sum: 0 };
      byUser.set(k, u);
    }
    u.games++;
    u.sum += r.dbk;
  }
  return [...byUser.values()].slice(0, limit).map(({ sum, ...u }) => ({ ...u, avgDbk: Math.round(sum / u.games) }));
}

// Bir kullanıcının tüm oyunları (yeniden eskiye).
async function history(mode, username, limit = 100) {
  const k = keyOf(username);
  const rows = (await impl.top(mode, MAX_ROWS)).filter((r) => keyOf(r.username) === k);
  rows.sort((a, b) => iso(b.createdAt).localeCompare(iso(a.createdAt)));
  const games = rows.length;
  return {
    username: rows[0] ? rows[0].username : username,
    games,
    best: games ? Math.max(...rows.map((r) => r.dbk)) : 0,
    avgDbk: games ? Math.round(rows.reduce((s, r) => s + r.dbk, 0) / games) : 0,
    rows: rows.slice(0, limit).map((r) => ({ ...r, createdAt: iso(r.createdAt) })),
  };
}

module.exports = { init, leaderboard, history, insert: (r) => impl.insert(r) };
