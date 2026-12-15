const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');
const { WORDS } = require('./words');
const { score, validWordList, cleanName } = require('./scoring');
const db = require('./db');

const PORT = process.env.PORT || 3000;
const DURATION = 60; // saniye
const COUNTDOWN = 3;
const FINISH_GRACE_MS = 5000;
const MAX_PLAYERS = 30;
const MAX_DBK = 300; // olanaksız sonuçları leaderboard'a alma

const app = express();
app.use(express.json({ limit: '50kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- HTTP API ----------
app.get('/api/leaderboard/:mode', async (req, res) => {
  const mode = req.params.mode;
  if (mode !== 'solo' && mode !== 'room') return res.status(400).json({ error: 'mode' });
  try {
    res.json(await db.leaderboard(mode, 50));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db' });
  }
});

app.get('/api/history/:mode/:name', async (req, res) => {
  const mode = req.params.mode;
  if (mode !== 'solo' && mode !== 'room') return res.status(400).json({ error: 'mode' });
  const name = cleanName(req.params.name);
  if (!name) return res.status(400).json({ error: 'name' });
  try {
    res.json(await db.history(mode, name));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db' });
  }
});

const TAKEN_MSG = 'Bu kullanıcı adı başka bir cihaza ait. Başka bir ad seç ya da o cihazdaki kurtarma kodunu gir.';

// Kullanıcı adı bu cihaza ait mi (ya da boşsa sahiplen)?
app.post('/api/claim', async (req, res) => {
  const username = cleanName((req.body || {}).name);
  if (username.length < 2) return res.status(400).json({ error: 'Kullanıcı adı en az 2 karakter olmalı.' });
  try {
    if (!(await db.claim(username, (req.body || {}).token))) return res.status(403).json({ error: TAKEN_MSG });
    res.json({ ok: true, name: username });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Sunucu hatası.' });
  }
});

app.post('/api/solo', async (req, res) => {
  const { name, words, typed, wrongChars, token } = req.body || {};
  const username = cleanName(name);
  if (username.length < 2) return res.status(400).json({ error: 'Kullanıcı adı en az 2 karakter olmalı.' });
  try {
    if (!(await db.claim(username, token))) return res.status(403).json({ error: TAKEN_MSG });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Sunucu hatası.' });
  }
  if (!validWordList(words)) return res.status(400).json({ error: 'Geçersiz kelime listesi.' });
  const result = score(words, typed, wrongChars);
  if (!result) return res.status(400).json({ error: 'Geçersiz sonuç.' });
  let saved = false;
  let reason = '';
  if (result.total === 0) {
    reason = 'Hiç kelime tamamlanmadı. Her kelimeden sonra boşluk tuşuna basmalısın.';
  } else if (result.dbk > MAX_DBK) {
    reason = 'Sonuç olağan dışı yüksek olduğu için geçersiz sayıldı.';
  } else {
    try {
      await db.insert({ mode: 'solo', username, ...result });
      saved = true;
    } catch (e) {
      console.error(e);
      reason = 'Veritabanına yazılırken bir hata oldu. Biraz sonra tekrar dene.';
    }
  }
  res.json({ name: username, saved, reason, ...result });
});

app.get('/api/words', (req, res) => res.json(shuffle(WORDS)));

const server = http.createServer(app);

// ---------- Odalar ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 32 * 1024 });
const rooms = new Map();
let nextId = 1;

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function newCode() {
  const chars = 'ABCDEFGHJKLMNPRSTUVYZ23456789';
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(c)) return c;
  }
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(room, msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const p of room.players.values()) {
    if (p.id !== exceptId && p.ws.readyState === 1) p.ws.send(data);
  }
}

function publicPlayers(room) {
  return [...room.players.values()].map((p) => ({
    id: p.id,
    name: p.name,
    ready: p.ready,
    inRound: p.inRound,
    host: p.id === room.hostId,
  }));
}

function sendRoom(room) {
  broadcast(room, { t: 'room', status: room.status, players: publicPlayers(room), hostId: room.hostId });
}

function liveStats(words, status) {
  let correct = 0, wrong = 0, keys = 0;
  for (let i = 0; i < status.length; i++) {
    if (status[i] === '1') {
      correct++;
      keys += words[i].length + 1;
    } else wrong++;
  }
  return { correct, wrong, dbk: Math.round(keys / 5) };
}

function checkStart(room) {
  if (room.status !== 'lobby') return;
  const ps = [...room.players.values()];
  if (ps.length > 0 && ps.every((p) => p.ready)) startCountdown(room);
}

function startCountdown(room) {
  room.status = 'countdown';
  room.words = shuffle(WORDS);
  for (const p of room.players.values()) {
    p.inRound = true;
    p.finished = false;
    p.result = null;
    p.progress = { status: '', cur: '' };
  }
  sendRoom(room);
  let n = COUNTDOWN;
  broadcast(room, { t: 'countdown', n, words: room.words });
  room.timer = setInterval(() => {
    n--;
    if (n > 0) return broadcast(room, { t: 'countdown', n });
    clearInterval(room.timer);
    startPlaying(room);
  }, 1000);
}

function startPlaying(room) {
  room.status = 'playing';
  room.endsAt = Date.now() + DURATION * 1000;
  for (const p of room.players.values()) p.ready = false;
  sendRoom(room);
  broadcast(room, { t: 'start', duration: DURATION });
  room.timer = setTimeout(() => {
    room.status = 'finishing';
    broadcast(room, { t: 'end' });
    room.timer = setTimeout(() => finalize(room), FINISH_GRACE_MS);
    maybeFinalizeEarly(room);
  }, DURATION * 1000);
}

function maybeFinalizeEarly(room) {
  if (room.status !== 'finishing') return;
  const pending = [...room.players.values()].filter((p) => p.inRound && !p.finished);
  if (pending.length === 0) {
    clearTimeout(room.timer);
    finalize(room);
  }
}

async function finalize(room) {
  if (room.status === 'results') return;
  room.status = 'results';
  const results = [];
  for (const p of room.players.values()) {
    if (p.inRound && p.result) results.push({ id: p.id, name: p.name, baseName: p.baseName, ...p.result });
  }
  results.sort((a, b) => b.dbk - a.dbk || a.errorRate - b.errorRate);
  results.forEach((r, i) => (r.rank = i + 1));
  broadcast(room, { t: 'results', results });
  sendRoom(room);
  if (results.length >= 2) {
    for (const r of results) {
      if (r.total > 0 && r.dbk <= MAX_DBK) {
        try {
          await db.insert({ mode: 'room', roomCode: room.code, ...r, username: r.baseName });
        } catch (e) {
          console.error(e);
        }
      }
    }
  }
}

function removePlayer(room, p) {
  room.players.delete(p.id);
  if (room.players.size === 0) {
    clearTimeout(room.timer);
    clearInterval(room.timer);
    // F5 atan tek oyuncu geri dönebilsin diye boş odayı 90 sn bekletiyoruz
    room.status = 'lobby';
    room.words = [];
    clearTimeout(room.emptyTimer);
    room.emptyTimer = setTimeout(() => {
      if (room.players.size === 0) rooms.delete(room.code);
    }, 90000);
    return;
  }
  if (room.hostId === p.id) room.hostId = room.players.values().next().value.id;
  broadcast(room, { t: 'left', id: p.id });
  sendRoom(room);
  if (room.status === 'lobby') checkStart(room);
  maybeFinalizeEarly(room);
}

function uniqueName(room, name) {
  const taken = new Set([...room.players.values()].map((p) => p.name.toLocaleLowerCase('tr')));
  if (!taken.has(name.toLocaleLowerCase('tr'))) return name;
  for (let i = 2; ; i++) {
    const n = `${name.slice(0, 13)} ${i}`;
    if (!taken.has(n.toLocaleLowerCase('tr'))) return n;
  }
}

function addPlayer(room, ws, name) {
  const p = {
    id: nextId++,
    ws,
    name: uniqueName(room, name),
    baseName: name,
    ready: false,
    inRound: false,
    finished: false,
    result: null,
    progress: { status: '', cur: '' },
  };
  room.players.set(p.id, p);
  if (!room.hostId) room.hostId = p.id;
  ws.player = p;
  ws.room = room;
  send(ws, { t: 'joined', code: room.code, you: p.id });
  const midGame = ['countdown', 'playing', 'finishing'].includes(room.status);
  sendRoom(room);
  if (midGame) {
    const progress = {};
    for (const q of room.players.values()) {
      if (q.inRound) progress[q.id] = { ...q.progress, ...liveStats(room.words, q.progress.status) };
    }
    send(ws, {
      t: 'spectate',
      words: room.words,
      remaining: room.status === 'countdown' ? DURATION : Math.max(0, Math.round((room.endsAt - Date.now()) / 1000)),
      progress,
    });
  }
  if (room.status === 'lobby') checkStart(room); // yeni gelen hazır değil: başlamayı engeller
  return p;
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    const p = ws.player;
    const room = ws.room;

    if (m.t === 'create' || m.t === 'join') {
      if (p || ws.joining) return;
      const name = cleanName(m.name);
      if (name.length < 2) return send(ws, { t: 'error', msg: 'Kullanıcı adı en az 2 karakter olmalı.' });
      ws.joining = true;
      db.claim(name, m.token)
        .then((ok) => {
          if (!ok) return send(ws, { t: 'error', msg: TAKEN_MSG, fatal: true });
          if (ws.player || ws.readyState !== 1) return;
          let r;
          if (m.t === 'create') {
            r = { code: newCode(), status: 'lobby', players: new Map(), hostId: null, words: [], timer: null, endsAt: 0 };
            rooms.set(r.code, r);
          } else {
            r = rooms.get(String(m.code || '').toUpperCase().trim());
            if (!r) return send(ws, { t: 'error', msg: 'Oda bulunamadı. Kodu kontrol et.', fatal: true });
            if (r.players.size >= MAX_PLAYERS) return send(ws, { t: 'error', msg: 'Oda dolu.', fatal: true });
          }
          clearTimeout(r.emptyTimer);
          addPlayer(r, ws, name);
        })
        .catch((e) => {
          console.error(e);
          send(ws, { t: 'error', msg: 'Sunucu hatası.', fatal: true });
        })
        .finally(() => (ws.joining = false));
      return;
    }

    if (!p || !room) return;

    if (m.t === 'ready') {
      if (room.status === 'results') {
        // yeni tur: odayı lobiye çevir
        room.status = 'lobby';
        for (const q of room.players.values()) {
          q.ready = false;
          q.inRound = false;
          q.result = null;
        }
      }
      if (room.status !== 'lobby') return;
      p.ready = !!m.ready;
      sendRoom(room);
      checkStart(room);
    } else if (m.t === 'progress') {
      if (room.status !== 'playing' || !p.inRound) return;
      const status = typeof m.status === 'string' && /^[01]*$/.test(m.status) ? m.status.slice(0, room.words.length) : null;
      if (status === null) return;
      const cur = typeof m.cur === 'string' ? m.cur.slice(0, 30) : '';
      p.progress = { status, cur };
      broadcast(room, { t: 'progress', id: p.id, status, cur, ...liveStats(room.words, status) }, p.id);
    } else if (m.t === 'finish') {
      if (!p.inRound || p.finished || !['playing', 'finishing'].includes(room.status)) return;
      const result = score(room.words, m.typed, m.wrongChars);
      p.finished = true;
      if (result) p.result = result;
      maybeFinalizeEarly(room);
    } else if (m.t === 'leave') {
      ws.room = null;
      ws.player = null;
      removePlayer(room, p);
    }
  });

  ws.on('close', () => {
    if (ws.room && ws.player) removePlayer(ws.room, ws.player);
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

db.init()
  .then(() => server.listen(PORT, () => console.log(`VURUŞ http://localhost:${PORT}`)))
  .catch((e) => {
    console.error('Veritabanı başlatılamadı:', e);
    process.exit(1);
  });
