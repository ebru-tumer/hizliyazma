'use strict';
const $ = (s, el = document) => el.querySelector(s);
const DURATION = 60;
const fmt = (n) => String(n).replace('.', ',');

// ---------- Durum ----------
let ws = null;
let myId = null;
let roomCode = null;
let roomPlayers = [];
let roomStatus = 'lobby';
let mode = null; // 'solo' | 'room'
let game = null; // aktif oyun
const strips = new Map(); // oyuncu id -> strip
let lastResults = null;
let roomGameMode = 'words'; // 'words' | 'sentence'
let sent = null; // aktif cümle yarışı

// ---------- Görünümler ----------
const views = ['home', 'lobby', 'game', 'results', 'board'];
function show(v) {
  views.forEach((n) => $('#view-' + n).classList.toggle('hidden', n !== v));
  document.querySelectorAll('.navbtn').forEach((b) => b.classList.toggle('active', b.dataset.go === v));
  window.scrollTo(0, 0);
  // F5 sonrası hangi ekranda olduğumuzu hatırla
  try { sessionStorage.setItem('hy-view', v === 'game' && mode === 'solo' ? 'solo' : v); } catch {}
  // F5 sonrası aynı sayfada kalmak için liderlik ekranını adres çubuğuna yaz
  try {
    if (v === 'board') history.replaceState(null, '', location.pathname + location.search + '#liderlik');
    else if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  } catch {}
  if (v === 'board') loadBoard(currentTab);
}

function getName() {
  return $('#name').value.replace(/\s+/g, ' ').trim();
}
// Bu cihaza ait gizli kimlik. Kullanıcı adını bu kimliğe bağlarız.
function getToken() {
  let t = localStorage.getItem('hy-token');
  if (!/^[a-f0-9]{32}$/.test(t || '')) {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    t = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('hy-token', t);
  }
  return t;
}

// Adı doğrular ve bu cihaza ait olup olmadığını sunucuya sorar.
async function needName() {
  const n = getName();
  if (n.length < 2) {
    $('#home-error').textContent = 'Önce en az 2 karakterlik bir kullanıcı adı yaz.';
    $('#name').focus();
    return null;
  }
  try {
    const r = await fetch('/api/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: n, token: getToken() }),
    });
    const j = await r.json();
    if (!r.ok) {
      $('#home-error').textContent = j.error || 'Bu ad kullanılamıyor.';
      show('home');
      $('#name').focus();
      return null;
    }
  } catch {
    $('#home-error').textContent = 'Sunucuya ulaşılamadı. Biraz sonra tekrar dene.';
    return null;
  }
  localStorage.setItem('hy-name', n);
  $('#home-error').textContent = '';
  return n;
}

// ---------- Klavye ısı haritası (Türkçe Q klavye) ----------
const KB_ROWS = [
  [['é', '"'], ['!', '1'], ["'", '2'], ['^', '3'], ['+', '4'], ['%', '5'], ['&', '6'], ['/', '7'], ['(', '8'], [')', '9'], ['=', '0'], ['?', '*'], ['_', '-'], 'Backspace:fill'],
  ['Tab:w15', 'q', 'w', 'e', 'r', 't', 'y', 'u', 'ı', 'o', 'p', 'ğ', 'ü', 'Enter:fill'],
  ['Caps Lock:w2', 'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ş', 'i', [';', ',']],
  ['Shift:w15', ['>', '<'], 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'ö', 'ç', [':', '.'], 'Shift:fill'],
  ['Ctrl:w15', 'Alt:w15', 'Boşluk:space', 'Alt Gr:w2', 'Ctrl:fill'],
];

function buildKeyboard(counts, kind) {
  const box = document.createElement('div');
  box.className = 'kb';
  const max = Math.max(1, ...Object.values(counts));
  KB_ROWS.forEach((row) => {
    const r = document.createElement('div');
    r.className = 'r';
    row.forEach((k) => {
      const d = document.createElement('div');
      d.className = 'key';
      if (Array.isArray(k)) {
        d.innerHTML = '<span></span>';
        d.firstChild.innerHTML = '';
        d.textContent = k[0] + ' ' + k[1];
      } else if (k.includes(':')) {
        const [label, cls] = k.split(':');
        d.textContent = label;
        d.classList.add(cls);
      } else {
        // Türkçe büyük harf: i -> İ, ı -> I
        d.textContent = k.toLocaleUpperCase('tr');
        const n = counts[k] || 0;
        if (n > 0) {
          const t = 0.3 + 0.7 * (n / max);
          const c = kind === 'wrong' ? '255, 42, 109' : '0, 240, 255';
          d.style.background = `rgba(${c}, ${t})`;
          d.style.color = '#07070a';
          d.style.borderColor = `rgb(${c})`;
          d.style.boxShadow = `0 0 ${Math.round(4 + 8 * (n / max))}px rgba(${c}, ${0.35 + 0.4 * (n / max)})`;
          d.title = n + ' kez';
        }
      }
      r.appendChild(d);
    });
    box.appendChild(r);
  });
  return box;
}

// ---------- Sonuç kartı ----------
function buildResultCard(res, isMe) {
  const wrap = document.createElement('div');
  wrap.className = 'result' + (isMe ? ' me' : '');
  const title = document.createElement('div');
  title.className = 'result-name';
  const left = document.createElement('span');
  left.textContent = (res.rank ? res.rank + '. ' : '') + res.name + (isMe ? ' (sen)' : '');
  const right = document.createElement('span');
  right.textContent = res.dbk + ' DBK';
  title.append(left, right);

  const row = (label, val, cls) => `<div class="row"><span>${label}</span><span class="${cls || ''}">${val}</span></div>`;
  const panels = document.createElement('div');
  panels.className = 'panels';
  panels.innerHTML =
    `<div class="panel"><div class="head">BOŞLUK HESABI (Katiplik)</div>` +
    row('Dakika Başına Kelime (DBK)', res.dbk) +
    row('Toplam Yazılan Kelime', res.total) +
    row('Doğru Yazılan Kelime', res.correct, 'green') +
    row('Yanlış Yazılan Kelime', res.wrong) +
    row('Hata Oranı', '% ' + fmt(res.errorRate.toFixed(2))) +
    row('Tuşvuruşları', res.keystrokes) +
    `<div class="row sm"><span><span class="green">Doğru</span> | <span class="redt">Yanlış</span></span><span><span class="green">${res.correctKeys}</span> | <span class="redt">${res.wrongKeys}</span></span></div>` +
    `<div class="row sm"><span>Dakika Başına Vuruş (DBV)</span><span>${res.correctKeys}</span></div></div>` +
    `<div class="panel"><div class="head">VURUŞ HESABI (Şampiyona)</div>` +
    row('Toplam Tuş Vuruşu', res.correctKeys) +
    row('Toplam Kelime Sayısı', Math.round(res.correctKeys / 5)) +
    row('Hata Sayısı', res.wrong, 'redt') +
    row('Hata Oranı', '% ' + fmt(res.keyErrorRate.toFixed(2))) +
    row('Test Süresi', '1:00') +
    `</div>`;

  const kbwrap = document.createElement('div');
  kbwrap.className = 'kbwrap';
  kbwrap.innerHTML = `<div class="kbtop"><span class="head">KLAVYE ISI HARİTASI</span><span class="kbtoggle"><button data-k="correct" title="Doğru yazılan harfler">✓</button><button data-k="wrong" class="on" title="Yanlış yazılan harfler">✕</button></span></div>`;
  const holder = document.createElement('div');
  kbwrap.appendChild(holder);
  const draw = (k) => {
    holder.replaceChildren(buildKeyboard(k === 'wrong' ? res.wrongChars : res.correctChars, k));
    kbwrap.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
  };
  kbwrap.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => draw(b.dataset.k)));
  draw('wrong');

  wrap.append(title, panels, kbwrap);
  return wrap;
}

// ---------- Kelime şeridi (strip) ----------
const PLAYER_COLORS = ['#00f0ff', '#ff2a6d', '#9d4dff', '#39ff14', '#ff9a00', '#ff4df0', '#00ffa3', '#4d8dff'];

function createStrip(player, words, isMe, spectator) {
  const el = document.createElement('div');
  el.className = 'strip' + (isMe ? ' me' : ' compact') + (spectator ? ' spectator' : '');
  // Kendi şeridim temanın vurgu rengi, diğerleri kendi renklerinde
  el.style.setProperty('--pc', isMe || player.id === undefined ? 'var(--yellow)' : PLAYER_COLORS[player.id % PLAYER_COLORS.length]);
  el.innerHTML =
    `<div class="strip-head"><span class="nm"></span><span class="st"><b class="dbk">0</b> DBK · <span class="g">0</span> doğru · <span class="r">0</span> yanlış</span></div>` +
    `<div class="bar"><i></i></div>` +
    `<div class="words"><div class="words-inner"></div></div>`;
  $('.nm', el).textContent = player.name + (isMe ? ' (sen)' : '');
  const inner = $('.words-inner', el);
  const spans = words.map((w) => {
    const s = document.createElement('span');
    s.textContent = w;
    inner.append(s, ' ');
    return s;
  });
  let typedEl = null;
  if (isMe && !spectator) {
    typedEl = document.createElement('input');
    typedEl.className = 'typing';
    typedEl.autocomplete = 'off';
    typedEl.spellcheck = false;
    typedEl.setAttribute('autocapitalize', 'off');
    typedEl.disabled = true;
    ['paste', 'cut', 'copy', 'drop'].forEach((ev) => typedEl.addEventListener(ev, (e) => e.preventDefault()));
  } else {
    typedEl = document.createElement('div');
    typedEl.className = 'typed';
  }
  el.appendChild(typedEl);
  const strip = { el, inner, spans, typedEl, bar: $('.bar i', el), scrollRow: 0 };
  setStripState(strip, '', '', false);
  return strip;
}

function setStripState(strip, status, cur, bad) {
  const { spans } = strip;
  for (let i = 0; i < spans.length; i++) {
    const c = i < status.length ? (status[i] === '1' ? 'ok' : 'no') : i === status.length ? 'cur' + (bad ? ' bad' : '') : '';
    if (spans[i].className !== c) spans[i].className = c;
  }
  strip.bar.style.width = (status.length / spans.length) * 100 + '%';
  const curSpan = spans[status.length];
  if (curSpan) {
    const off = curSpan.offsetTop - spans[0].offsetTop;
    strip.inner.style.transform = `translateY(${-off}px)`;
  }
  if (strip.typedEl.tagName === 'DIV') strip.typedEl.textContent = cur;
}

function setStripStats(strip, dbk, correct, wrong) {
  $('.dbk', strip.el).textContent = dbk;
  $('.g', strip.el).textContent = correct;
  $('.r', strip.el).textContent = wrong;
}

// ---------- Oyun motoru (kendi şeridim) ----------
class Game {
  constructor(words, strip, opts) {
    this.words = words;
    this.strip = strip;
    this.opts = opts; // {autoStart, onProgress, onFinish}
    this.idx = 0;
    this.status = '';
    this.typed = [];
    this.wrongChars = '';
    this.wordBad = false;
    this.correctKeys = 0;
    this.correct = 0;
    this.wrong = 0;
    this.running = false;
    this.done = false;
    this.startAt = 0;
    this.input = strip.typedEl;
    this.onInput = this.onInput.bind(this);
    // Enter tuşu da boşluk gibi kelimeyi geçirir
    this.onKey = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      this.input.value += ' ';
      this.onInput();
    };
    this.input.addEventListener('input', this.onInput);
    this.input.addEventListener('keydown', this.onKey);
  }

  enable() {
    this.input.disabled = false;
    this.input.value = '';
    this.input.focus();
  }

  start() {
    if (this.running || this.done) return;
    this.running = true;
    this.startAt = performance.now();
    this.tick = setInterval(() => this.updateTimer(), 200);
    this.updateTimer();
  }

  elapsed() {
    return (performance.now() - this.startAt) / 1000;
  }

  updateTimer() {
    const left = Math.max(0, DURATION - this.elapsed());
    const s = Math.ceil(left);
    const t = $('#timer');
    t.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    t.classList.toggle('low', s <= 10);
    if (left <= 0) this.finish();
  }

  onInput() {
    if (this.done) return;
    let v = this.input.value;
    if (!this.running && this.opts.autoStart) {
      if (v.trim() === '') {
        this.input.value = '';
        return;
      }
      this.start();
    }
    if (!this.running) {
      this.input.value = '';
      return;
    }
    if (/\s/.test(v)) {
      const word = v.split(/\s+/)[0];
      const rest = v.split(/\s+/).slice(1).join('');
      if (word === '') {
        this.input.value = '';
        return;
      }
      this.commit(word);
      this.input.value = rest;
      v = rest;
    }
    const target = this.words[this.idx];
    const bad = target === undefined ? false : !target.startsWith(v);
    if (bad && !this.wordBad && v.length > 0) {
      const ch = target && target[v.length - 1];
      if (ch) this.wrongChars += ch;
    }
    this.wordBad = bad;
    setStripState(this.strip, this.status, '', bad);
    this.opts.onProgress && this.opts.onProgress(this.status, v);
  }

  commit(word) {
    const target = this.words[this.idx];
    if (target === undefined) return;
    this.typed.push(word);
    if (word === target) {
      this.status += '1';
      this.correct++;
      this.correctKeys += target.length + 1;
    } else {
      this.status += '0';
      this.wrong++;
    }
    this.idx++;
    this.wordBad = false;
    const dbk = Math.round(this.correctKeys / 5);
    setStripStats(this.strip, dbk, this.correct, this.wrong);
    setStripState(this.strip, this.status, '', false);
  }

  finish() {
    if (this.done) return;
    this.done = true;
    this.running = false;
    clearInterval(this.tick);
    this.input.disabled = true;
    this.input.removeEventListener('input', this.onInput);
    this.input.removeEventListener('keydown', this.onKey);
    $('#timer').textContent = '0:00';
    this.opts.onFinish({ typed: this.typed, wrongChars: this.wrongChars });
  }

  destroy() {
    clearInterval(this.tick);
    this.done = true;
    this.input.removeEventListener('input', this.onInput);
    this.input.removeEventListener('keydown', this.onKey);
  }
}

function resetGameView(info) {
  if (game) game.destroy();
  game = null;
  if (sent) clearInterval(sent.tick);
  sent = null;
  $('#sentence-wrap').classList.add('hidden');
  $('#strips').classList.remove('hidden');
  $('#sentence').replaceChildren();
  $('#slanes').replaceChildren();
  const si = $('#sentence-input');
  si.value = '';
  si.disabled = true;
  strips.clear();
  $('#strips').replaceChildren();
  $('#timer').textContent = '1:00';
  $('#timer').classList.remove('low');
  $('#game-info').textContent = info || '';
  $('#game-hint').textContent = '';
  $('#countdown').classList.add('hidden');
}

// ---------- Tek başına ----------
async function startSolo() {
  const name = await needName();
  if (!name) return;
  mode = 'solo';
  const words = await (await fetch('/api/words')).json();
  resetGameView('Tek başına · ' + name);
  const strip = createStrip({ name }, words, true, false);
  strips.set('me', strip);
  $('#strips').appendChild(strip.el);
  setStripState(strip, '', '', false);
  game = new Game(words, strip, {
    autoStart: true,
    onFinish: async (data) => {
      $('#game-hint').textContent = 'Süre doldu! Sonuç hesaplanıyor...';
      try {
        const r = await fetch('/api/solo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, token: getToken(), words, ...data }),
        });
        const res = await r.json();
        if (!r.ok) throw new Error(res.error || 'Hata');
        showResults([{ ...res, id: 'me' }], 'Sonucun', res.saved ? 'Sonuç liderlik tablosuna kaydedildi.' : 'Bu sonuç liderlik tablosuna KAYDEDİLMEDİ. ' + (res.reason || ''), !res.saved);
      } catch (e) {
        $('#game-hint').textContent = 'Sonuç gönderilemedi: ' + e.message;
      }
    },
  });
  show('game');
  game.enable();
  $('#game-hint').textContent = 'Yazmaya başladığın anda 1 dakika başlar. Kelimeyi bitirince boşluk tuşuna bas.';
}

// ---------- Oda bağlantısı ----------
function connect(first) {
  closeWs();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => ws.send(JSON.stringify(first));
  ws.onmessage = (e) => handleMsg(JSON.parse(e.data));
  ws.onclose = () => {
    if (mode === 'room' && ws && roomCode) {
      $('#home-error').textContent = 'Bağlantı koptu.';
      leaveRoom(true);
    }
  };
}
function closeWs() {
  if (ws) {
    const w = ws;
    ws = null;
    try { w.close(); } catch {}
  }
}
function wsSend(o) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
}

function leaveRoom(silent) {
  if (ws) wsSend({ t: 'leave' });
  closeWs();
  roomCode = null;
  mode = null;
  resetGameView();
  try { sessionStorage.removeItem('hy-room'); } catch {}
  history.replaceState(null, '', location.pathname);
  show('home');
}

async function createRoom() {
  const name = await needName();
  if (!name) return;
  mode = 'room';
  connect({ t: 'create', name, token: getToken() });
}
async function joinRoom(code) {
  code = (code || '').toUpperCase().trim();
  if (code.length < 3) {
    $('#home-error').textContent = 'Oda kodunu yaz.';
    return;
  }
  const name = await needName();
  if (!name) return;
  mode = 'room';
  connect({ t: 'join', code, name, token: getToken() });
}

function renderLobby() {
  const ul = $('#lobby-players');
  ul.replaceChildren();
  roomPlayers.forEach((p) => {
    const li = document.createElement('li');
    const nm = document.createElement('span');
    nm.textContent = p.name + (p.host ? ' 👑' : '') + (p.id === myId ? ' (sen)' : '');
    if (p.id === myId) nm.className = 'you';
    const b = document.createElement('span');
    b.className = 'badge' + (p.ready ? ' ok' : '');
    b.textContent = p.ready ? 'Hazır' : 'Bekliyor';
    li.append(nm, b);
    ul.appendChild(li);
  });
  const me = roomPlayers.find((p) => p.id === myId);
  $('#btn-ready').textContent = me && me.ready ? 'Hazır değilim' : 'Hazırım';
  const isHost = !!(me && me.host);
  document.querySelectorAll('.modebtn').forEach((b) => {
    b.classList.toggle('active', b.dataset.gm === roomGameMode);
    b.disabled = !isHost;
  });
  $('#mode-note').textContent =
    (roomGameMode === 'sentence'
      ? 'Herkese aynı Türkçe cümle gelir. Büyük/küçük harf ve noktalamayı da doğru yazmalısın. İlk bitiren kazanır; yazarken herkesin cümlenin neresinde olduğunu görürsün.'
      : 'Herkese aynı kelimeler gelir, 1 dakika boyunca en çok kelimeyi doğru yazan kazanır.') +
    (isHost ? '' : ' Modu oda kurucusu seçer.');
}

// ---------- Cümle yarışı ----------
const playerColor = (id) => (id === myId ? 'var(--yellow)' : PLAYER_COLORS[id % PLAYER_COLORS.length]);
const commonPrefix = (a, b) => {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
};

function buildSentenceGame(text, spectator, players) {
  resetGameView('Cümle yarışı · Oda ' + roomCode);
  $('#strips').classList.add('hidden');
  $('#sentence-wrap').classList.remove('hidden');
  $('#timer').textContent = '1:30';
  sent = { text, typed: '', errs: 0, wasOk: true, pos: new Map(), names: new Map(), lanes: new Map(), running: false, done: false, spectator, tick: null };
  (players || roomPlayers)
    .filter((p) => p.inRound)
    .sort((a, b) => (a.id === myId ? -1 : b.id === myId ? 1 : a.id - b.id))
    .forEach((p) => {
      sent.pos.set(p.id, 0);
      sent.names.set(p.id, p.id === myId ? 'sen' : p.name);
      const el = document.createElement('div');
      el.className = 'lane' + (p.id === myId ? ' me' : '');
      el.style.setProperty('--pc', playerColor(p.id));
      el.innerHTML = '<span class="nm"></span><div class="bar"><i></i></div><span class="pct">0%</span>';
      $('.nm', el).textContent = p.id === myId ? p.name + ' (sen)' : p.name;
      $('#slanes').appendChild(el);
      sent.lanes.set(p.id, { el, fill: $('.bar i', el), pct: $('.pct', el) });
    });
  const input = $('#sentence-input');
  input.maxLength = text.length + 5;
  input.placeholder = spectator ? 'İzleyici olarak katıldın' : 'Cümleyi buraya yaz...';
  input.value = '';
  input.disabled = true;
  renderSentence();
  show('game');
}

function renderSentence() {
  if (!sent) return;
  const { text, typed } = sent;
  const ok = commonPrefix(typed, text);
  const marks = new Map();
  for (const [id, pos] of sent.pos) {
    if (id === myId) continue;
    if (!marks.has(pos)) marks.set(pos, []);
    marks.get(pos).push(id);
  }
  const box = $('#sentence');
  box.replaceChildren();
  for (let i = 0; i <= text.length; i++) {
    (marks.get(i) || []).forEach((id, k) => {
      const mk = document.createElement('i');
      mk.className = 'mk';
      mk.style.setProperty('--pc', playerColor(id));
      mk.style.setProperty('--k', k);
      const b = document.createElement('b');
      b.textContent = sent.names.get(id) || '?';
      mk.appendChild(b);
      box.appendChild(mk);
    });
    if (i === text.length) break;
    const c = document.createElement('span');
    c.textContent = text[i];
    if (i < ok) c.className = 'ok';
    else if (i < typed.length) c.className = 'no';
    else if (i === typed.length) c.className = 'cur' + (typed.length > ok ? ' bad' : '');
    box.appendChild(c);
  }
  for (const [id, pos] of sent.pos) {
    const l = sent.lanes.get(id);
    if (!l) continue;
    const pct = Math.round((pos / text.length) * 100);
    l.fill.style.width = pct + '%';
    l.pct.textContent = pct + '%';
  }
}

function sentenceStart(duration) {
  if (!sent) return;
  sent.running = true;
  const end = performance.now() + duration * 1000;
  clearInterval(sent.tick);
  sent.tick = setInterval(() => {
    const s = Math.max(0, Math.ceil((end - performance.now()) / 1000));
    $('#timer').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    $('#timer').classList.toggle('low', s <= 10);
    if (s <= 0) clearInterval(sent.tick);
  }, 200);
  if (!sent.spectator) {
    const input = $('#sentence-input');
    input.disabled = false;
    input.value = '';
    input.focus();
  }
}

function onSentenceInput() {
  if (!sent || !sent.running || sent.done || sent.spectator) {
    $('#sentence-input').value = '';
    return;
  }
  const v = $('#sentence-input').value;
  const good = sent.text.startsWith(v);
  if (!good && sent.wasOk && v.length > sent.typed.length) sent.errs++;
  sent.wasOk = good;
  sent.typed = v;
  sent.pos.set(myId, commonPrefix(v, sent.text));
  renderSentence();
  wsSend({ t: 'sprog', typed: v, errs: sent.errs });
  if (v === sent.text) {
    sent.done = true;
    $('#sentence-input').disabled = true;
    $('#game-hint').textContent = 'Bitirdin! Sonuç hesaplanıyor...';
  }
}
['paste', 'cut', 'copy', 'drop'].forEach((ev) => $('#sentence-input').addEventListener(ev, (e) => e.preventDefault()));
$('#sentence-input').addEventListener('input', onSentenceInput);

function showSentenceResults(m) {
  const box = $('#results');
  box.replaceChildren();
  $('#results-title').textContent = 'Cümle yarışı · Oda ' + roomCode;
  const win = m.results.find((r) => r.id === m.winnerId);
  const note = document.createElement('p');
  note.className = win && m.saved ? 'savenote center' : 'savenote warn center';
  note.textContent = win
    ? `Kazanan: ${win.name} · ${fmt((win.timeMs / 1000).toFixed(1))} sn · ${win.dbk} DBK · ` + (m.saved ? 'Cümle yarışı liderlik tablosuna kaydedildi.' : 'KAYDEDİLMEDİ: tablo için turda en az 2 kişi olmalı.')
    : 'Süre doldu, cümleyi kimse bitiremedi.';
  box.appendChild(note);
  const quote = document.createElement('div');
  quote.className = 'sentence-quote';
  quote.textContent = m.sentence;
  box.appendChild(quote);
  const table = document.createElement('table');
  table.innerHTML = '<thead><tr><th>#</th><th>Oyuncu</th><th>Sonuç</th><th>Hata</th><th>Galibiyet</th></tr></thead>';
  const tb = document.createElement('tbody');
  m.results.forEach((r) => {
    const tr = document.createElement('tr');
    if (r.id === myId) tr.className = 'meRow';
    const res = r.timeMs ? fmt((r.timeMs / 1000).toFixed(1)) + ' sn' : '% ' + Math.round((r.pos / r.total) * 100);
    [String(r.rank).padStart(2, '0'), r.name + (r.id === myId ? ' (sen)' : ''), res, r.errs, r.wins].forEach((c, j) => {
      const td = document.createElement('td');
      td.textContent = c;
      if (j >= 2) td.style.textAlign = 'right';
      tr.appendChild(td);
    });
    tb.appendChild(tr);
  });
  table.appendChild(tb);
  box.appendChild(table);
  $('#btn-again').textContent = 'Yeni tur (Hazırım)';
  show('results');
}

function buildRoomGame(words, spectator) {
  resetGameView('Oda ' + roomCode);
  roomPlayers
    .filter((p) => p.inRound || p.id === myId)
    .sort((a, b) => (a.id === myId ? -1 : b.id === myId ? 1 : a.id - b.id))
    .forEach((p) => {
      if (!p.inRound && !spectator) return;
      const isMe = p.id === myId && !spectator;
      if (p.id === myId && spectator) return;
      const strip = createStrip(p, words, isMe, !isMe && false);
      strips.set(p.id, strip);
      $('#strips').appendChild(strip.el);
    });
  const mine = strips.get(myId);
  if (mine && !spectator) {
    game = new Game(words, mine, {
      autoStart: false,
      onProgress: (status, cur) => wsSend({ t: 'progress', status, cur }),
      onFinish: (data) => {
        wsSend({ t: 'finish', ...data });
        $('#game-hint').textContent = 'Süre doldu! Diğer oyuncular bekleniyor...';
      },
    });
  }
  show('game');
}

function handleMsg(m) {
  switch (m.t) {
    case 'joined':
      myId = m.you;
      roomCode = m.code;
      $('#room-code').textContent = m.code;
      $('#invite-link').value = `${location.origin}/?oda=${m.code}`;
      history.replaceState(null, '', '?oda=' + m.code);
      try { sessionStorage.setItem('hy-room', m.code); } catch {}
      show('lobby');
      break;
    case 'room':
      roomPlayers = m.players;
      roomStatus = m.status;
      roomGameMode = m.gameMode || 'words';
      renderLobby();
      break;
    case 'error':
      $('#home-error').textContent = m.msg;
      if (m.fatal || !roomCode) {
        closeWs();
        mode = null;
        show('home');
      }
      break;
    case 'countdown':
      if (m.words) buildRoomGame(m.words, false);
      if (m.sentence) buildSentenceGame(m.sentence, false);
      if (game && game.input && !game.input.disabled) game.input.blur();
      $('#countdown').textContent = m.n;
      $('#countdown').classList.remove('hidden');
      $('#game-hint').textContent = sent ? 'Hazır ol! Herkese aynı cümle gelecek.' : 'Hazır ol! Aynı kelimeler herkese gelecek.';
      break;
    case 'start':
      $('#countdown').classList.add('hidden');
      if (sent) {
        $('#game-hint').textContent = 'Başla! Cümleyi harfi harfine, noktalamasıyla yaz. İlk bitiren kazanır.';
        sentenceStart(m.duration || 90);
        break;
      }
      $('#game-hint').textContent = 'Başla! Kelimeyi bitirince boşluk tuşuna bas.';
      if (game) {
        game.enable();
        game.start();
      }
      break;
    case 'spectate':
      if (m.sentence) {
        buildSentenceGame(m.sentence, true, m.players);
        for (const [id, pos] of Object.entries(m.positions || {})) sent.pos.set(Number(id), pos);
        renderSentence();
        $('#game-hint').textContent = 'Tur devam ediyor, izleyici olarak katıldın. Bir sonraki turda sen de yarışırsın.';
        spectateTimer(m.remaining);
        break;
      }
      buildRoomGame(m.words, true);
      for (const [id, pr] of Object.entries(m.progress)) {
        const s = strips.get(Number(id));
        if (s) {
          setStripState(s, pr.status, pr.cur, false);
          setStripStats(s, pr.dbk, pr.correct, pr.wrong);
        }
      }
      $('#game-hint').textContent = 'Tur devam ediyor, izleyici olarak katıldın. Bir sonraki turda sen de yarışırsın.';
      spectateTimer(m.remaining);
      break;
    case 'progress': {
      const s = strips.get(m.id);
      if (s) {
        setStripState(s, m.status, m.cur, false);
        setStripStats(s, m.dbk, m.correct, m.wrong);
      }
      break;
    }
    case 'sprog':
      if (sent) {
        sent.pos.set(m.id, m.pos);
        renderSentence();
      }
      break;
    case 'sresults':
      if (sent) clearInterval(sent.tick);
      spectateStop();
      $('#countdown').classList.add('hidden');
      showSentenceResults(m);
      break;
    case 'end':
      if (game && !game.done) game.finish();
      spectateStop();
      break;
    case 'results':
      lastResults = m.results;
      spectateStop();
      $('#countdown').classList.add('hidden');
      showResults(
        m.results,
        'Sonuçlar · Oda ' + roomCode,
        m.results.length >= 2
          ? 'Sonuçlar "Arkadaşlarla" liderlik tablosuna kaydedildi (hiç kelime tamamlamayanlar hariç).'
          : 'Sonuçlar KAYDEDİLMEDİ: "Arkadaşlarla" tablosu için turu en az 2 kişinin bitirmesi gerekir.',
        m.results.length < 2
      );
      break;
    case 'left': {
      const l = sent && sent.lanes.get(m.id);
      if (l) l.el.style.opacity = '.4';
      const s = strips.get(m.id);
      if (s) s.el.style.opacity = '.4';
      break;
    }
  }
}

let specTick = null;
function spectateTimer(rem) {
  spectateStop();
  const end = performance.now() + rem * 1000;
  specTick = setInterval(() => {
    const s = Math.max(0, Math.ceil((end - performance.now()) / 1000));
    $('#timer').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    if (s <= 0) spectateStop();
  }, 250);
}
function spectateStop() {
  clearInterval(specTick);
  specTick = null;
}

// ---------- Sonuç ekranı ----------
function showResults(list, title, note, warn) {
  try { sessionStorage.setItem('hy-results', JSON.stringify({ list, title, note, warn, mode })); } catch {}
  $('#results-title').textContent = title;
  const box = $('#results');
  box.replaceChildren();
  if (note) {
    const p = document.createElement('p');
    p.className = warn ? 'savenote warn center' : 'savenote center';
    p.textContent = note;
    box.appendChild(p);
  }
  list.forEach((r) => box.appendChild(buildResultCard(r, mode === 'solo' || r.id === myId)));
  $('#btn-again').textContent = mode === 'solo' ? 'Tekrar dene' : 'Yeni tur (Hazırım)';
  show('results');
}

// ---------- Liderlik tablosu ----------
let currentTab = 'solo';
async function loadBoard(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.mode === tab));
  const body = $('#board-table tbody');
  body.replaceChildren();
  const sentenceTab = tab === 'sentence';
  $('#board-table thead').innerHTML = sentenceTab
    ? '<tr><th>#</th><th>Kullanıcı</th><th>En iyi DBK</th><th>En iyi süre</th><th>Hata</th><th>Galibiyet</th><th>Ort. DBK</th></tr>'
    : '<tr><th>#</th><th>Kullanıcı</th><th>En iyi DBK</th><th>Doğru</th><th>Yanlış</th><th>Hata %</th><th>Oyun</th><th>Ort. DBK</th></tr>';
  $('#board-note').textContent = sentenceTab
    ? 'Cümle yarışında turu kazananların süresi kaydedilir (en az 2 yarışmacı olan odalarda). DBK = cümlenin harf sayısı ÷ 5 ÷ geçen dakika. Geçmişini görmek için kullanıcı adına tıkla.'
    : 'Her kullanıcının en yüksek DBK (dakika başına kelime) sonucu gösterilir. Tüm oyunların kaydedilir; geçmişini görmek için kullanıcı adına tıkla.';
  let rows = [];
  try {
    rows = await (await fetch('/api/leaderboard/' + tab)).json();
  } catch {}
  $('#board-empty').classList.toggle('hidden', rows.length > 0);
  $('#board-table').classList.toggle('hidden', rows.length === 0);
  rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    const cells = sentenceTab
      ? [String(i + 1).padStart(2, '0'), r.username, r.dbk, fmt((r.timeMs / 1000).toFixed(1)) + ' sn', r.wrong, r.games, r.avgDbk]
      : [String(i + 1).padStart(2, '0'), r.username, r.dbk, r.correct, r.wrong, '% ' + fmt(Number(r.errorRate).toFixed(2)), r.games, r.avgDbk];
    cells.forEach((c, j) => {
      const td = document.createElement('td');
      if (j === 1) {
        const b = document.createElement('button');
        b.className = 'userlink';
        b.textContent = c;
        b.title = 'Geçmişi göster';
        b.addEventListener('click', () => openHistory(tab, r.username));
        td.appendChild(b);
      } else {
        td.textContent = c;
      }
      if (j >= 2) td.style.textAlign = 'right';
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
}

// ---------- Oyuncu geçmişi ----------
async function openHistory(tab, name) {
  const modal = $('#history-modal');
  $('#history-title').textContent = name;
  $('#history-summary').textContent = 'Yükleniyor...';
  const body = $('#history-table tbody');
  body.replaceChildren();
  modal.classList.remove('hidden');
  let h;
  try {
    h = await (await fetch(`/api/history/${tab}/${encodeURIComponent(name)}`)).json();
  } catch {
    $('#history-summary').textContent = 'Geçmiş yüklenemedi.';
    return;
  }
  const sentenceTab = tab === 'sentence';
  $('#history-table thead').innerHTML = sentenceTab
    ? '<tr><th>Tarih</th><th>DBK</th><th>Süre</th><th>Hata</th></tr>'
    : '<tr><th>Tarih</th><th>DBK</th><th>Doğru</th><th>Yanlış</th><th>Hata %</th></tr>';
  $('#history-title').textContent = name + ' · ' + (tab === 'solo' ? 'Tek başına' : tab === 'room' ? 'Arkadaşlarla' : 'Cümle yarışı');
  $('#history-summary').textContent = `${h.games} ${sentenceTab ? 'galibiyet' : 'oyun'} · en iyi ${h.best} DBK · ortalama ${h.avgDbk} DBK` + (h.games > h.rows.length ? ` · son ${h.rows.length} oyun gösteriliyor` : '');
  let bestMarked = false;
  h.rows.forEach((r) => {
    const tr = document.createElement('tr');
    if (!bestMarked && r.dbk === h.best) {
      tr.className = 'best';
      bestMarked = true;
    }
    const when = new Date(r.createdAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
    const cells = sentenceTab ? [when, r.dbk, fmt((r.timeMs / 1000).toFixed(1)) + ' sn', r.wrong] : [when, r.dbk, r.correct, r.wrong, '% ' + fmt(Number(r.errorRate).toFixed(2))];
    cells.forEach((c, j) => {
      const td = document.createElement('td');
      td.textContent = c;
      if (j > 0) td.style.textAlign = 'right';
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
}
function closeHistory() {
  $('#history-modal').classList.add('hidden');
}
$('#history-close').addEventListener('click', closeHistory);
$('#history-modal').addEventListener('click', (e) => e.target.id === 'history-modal' && closeHistory());
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeHistory());

// ---------- Olaylar ----------
document.querySelectorAll('.navbtn').forEach((b) =>
  b.addEventListener('click', () => {
    const go = b.dataset.go;
    if (go === 'home' && mode === 'room' && roomCode) {
      // oda içindeyken Ana Sayfa -> lobiye dön
      return show(roomStatus === 'playing' || roomStatus === 'countdown' ? 'game' : 'lobby');
    }
    if (go === 'home') return show('home');
    show(go);
  })
);
$('#brand').addEventListener('click', () => {
  if (mode === 'room' && roomCode) return;
  show('home');
});
$('#btn-solo').addEventListener('click', startSolo);
$('#btn-create').addEventListener('click', createRoom);
$('#btn-join').addEventListener('click', () => joinRoom($('#code').value));
$('#code').addEventListener('keydown', (e) => e.key === 'Enter' && joinRoom($('#code').value));
$('#name').addEventListener('keydown', (e) => e.key === 'Enter' && ($('#code').value ? joinRoom($('#code').value) : null));
$('#btn-ready').addEventListener('click', () => {
  const me = roomPlayers.find((p) => p.id === myId);
  wsSend({ t: 'ready', ready: !(me && me.ready) });
});
$('#btn-leave-lobby').addEventListener('click', () => leaveRoom());
document.querySelectorAll('.modebtn').forEach((b) => b.addEventListener('click', () => wsSend({ t: 'setmode', mode: b.dataset.gm })));
$('#btn-leave-results').addEventListener('click', () => (mode === 'room' ? leaveRoom() : show('home')));
$('#btn-to-board').addEventListener('click', () => show('board'));
$('#btn-copy').addEventListener('click', async () => {
  const inp = $('#invite-link');
  try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand('copy'); }
  $('#btn-copy').textContent = 'Kopyalandı ✓';
  setTimeout(() => ($('#btn-copy').textContent = 'Linki kopyala'), 1500);
});
$('#btn-again').addEventListener('click', () => {
  if (mode === 'solo') return startSolo();
  wsSend({ t: 'ready', ready: true });
  show('lobby');
});
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => loadBoard(t.dataset.mode)));

// ---------- Kurtarma kodu ----------
$('#rec-code').value = getToken();
$('#rec-copy').addEventListener('click', async () => {
  const inp = $('#rec-code');
  try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand('copy'); }
  $('#rec-copy').textContent = 'Kopyalandı ✓';
  setTimeout(() => ($('#rec-copy').textContent = 'Kopyala'), 1500);
});
$('#rec-use').addEventListener('click', () => {
  const code = $('#rec-input').value.trim().toLowerCase();
  const msg = $('#rec-msg');
  if (!/^[a-f0-9]{32}$/.test(code)) {
    msg.className = 'small bad';
    msg.textContent = 'Kod 32 karakterlik harf-rakam dizisi olmalı.';
    return;
  }
  if (!confirm('Bu cihaz artık o koda ait kullanıcı adlarıyla oynayacak. Bu cihazın şu anki kodu değişecek. Devam edilsin mi?')) return;
  localStorage.setItem('hy-token', code);
  $('#rec-code').value = code;
  $('#rec-input').value = '';
  msg.className = 'small ok';
  msg.textContent = 'Kod kullanıldı. Artık o kodun adlarıyla oynayabilirsin.';
});

// ---------- Tema (açık / koyu) ----------
$('#theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('hy-theme', next); } catch {}
});

// ---------- Açılış ----------
$('#name').value = localStorage.getItem('hy-name') || '';
const urlCode = new URLSearchParams(location.search).get('oda');
if (urlCode) {
  $('#code').value = urlCode.toUpperCase().slice(0, 5);
  $('#btn-join').classList.add('primary');
  $('#btn-create').classList.remove('primary');
  $('#home-error').textContent = '';
  $('#name').focus();
}
// F5 sonrası: aynı odaya otomatik geri dön, ya da liderlik ekranında kal
function savedView() {
  try { return sessionStorage.getItem('hy-view'); } catch { return null; }
}
function savedResults() {
  try { return JSON.parse(sessionStorage.getItem('hy-results')); } catch { return null; }
}
let savedRoom = null;
try { savedRoom = sessionStorage.getItem('hy-room'); } catch {}
if (urlCode && savedRoom && savedRoom === urlCode.toUpperCase() && $('#name').value) {
  show('home');
  joinRoom(savedRoom);
} else if (savedView() === 'solo' && $('#name').value) {
  startSolo(); // tek başına oyun ortasında F5: oyun sıfırlanır ama oyun ekranında kalırız
} else if (savedView() === 'results' && savedResults() && savedResults().mode === 'solo') {
  const r = savedResults();
  mode = 'solo';
  showResults(r.list, r.title, r.note, r.warn);
} else if (location.hash === '#liderlik') {
  show('board');
} else {
  show('home');
}
