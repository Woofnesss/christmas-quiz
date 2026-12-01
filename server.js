// Christmas Quiz server: keeps every game ("room") in memory. Several teachers can run games at the same time.
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 5000, pingTimeout: 9000 });
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// ---------- settings you may want to tweak ----------
// hat colours are applied in the browser with a CSS filter (see public/js/shared.js)
const COLORS = [
  { name: 'Red',    css: '#d93a2b', filter: 'brightness(1.05)' },
  { name: 'Blue',   css: '#2f7fe8', filter: 'hue-rotate(205deg) brightness(1.3)' },
  { name: 'Green',  css: '#2f9e4a', filter: 'hue-rotate(120deg) brightness(1.35) saturate(1.2)' },
  { name: 'Yellow', css: '#e8b800', filter: 'hue-rotate(58deg) brightness(3.2) saturate(1.3)' },
  { name: 'Purple', css: '#8e4fd1', filter: 'hue-rotate(265deg) brightness(1.3)' },
  { name: 'Pink',   css: '#e24fa8', filter: 'hue-rotate(318deg) brightness(1.3)' },
];
const EARLY_LOCKOUT_MS = 1000;   // a team that buzzes before buzzers open is locked out this long
const WRONG_PAUSE_MS = 1500;     // pause after a wrong answer before buzzers reopen
const SNOWBALL_LOCK_MS = 3600;   // "Next" is ignored while a snowball animation is playing
const ROUND_INTRO_MS = 3200;

// ---------- question sets (sets/*.csv) ----------
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(x => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}
function parseSet(id, name, text) {
  const rows = parseCSV(text);
  if (!rows.length) return null;
  const head = rows[0].map(h => h.trim().toLowerCase());
  const hasHead = head.includes('question');
  const qi = hasHead ? head.indexOf('question') : 0;
  const ai = hasHead ? head.indexOf('answer') : 1;
  const ti = hasHead ? head.indexOf('type') : 2;
  const questions = rows.slice(hasHead ? 1 : 0).map(r => {
    const t = (r[ti] || '').trim().toLowerCase();
    return { text: (r[qi] || '').trim(), answer: (r[ai] || '').trim(), type: t === 'present' || t === 'snowball' ? t : '' };
  }).filter(q => q.text);
  return questions.length ? { id, name, questions } : null;
}
const SETS = new Map();
function loadSets() {
  const dir = path.join(__dirname, 'sets');
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.toLowerCase().endsWith('.csv')) continue;
    const id = f.replace(/\.csv$/i, '');
    const s = parseSet(id, id.replace(/[_-]+/g, ' '), fs.readFileSync(path.join(dir, f), 'utf8'));
    if (s) SETS.set(id, s);
  }
  console.log('Loaded sets:', [...SETS.keys()].join(', '));
}
loadSets();

// ---------- rooms ----------
const rooms = new Map();
let teamSeq = 1;
const rnd = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = ''; for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
    if (!rooms.has(c)) return c;
  }
}
function createRoom() {
  const room = {
    code: newCode(), pin: String(1000 + Math.floor(Math.random() * 9000)),
    phase: 'lobby', teams: [], custom: new Map(), timers: [], touched: Date.now(),
    cfg: { goal: 3, openDelay: 2000, snowballChance: 0.3, rounds: [SETS.keys().next().value].filter(Boolean) },
    roundIdx: 0, pool: [], q: null, qNum: 0, buzzedId: null, winners: [], nextOkAt: 0,
  };
  rooms.set(room.code, room);
  return room;
}
function later(room, ms, fn) { const t = setTimeout(() => { room.timers = room.timers.filter(x => x !== t); fn(); }, ms); room.timers.push(t); }
function clearTimers(room) { room.timers.forEach(clearTimeout); room.timers = []; }
function setList(room) {
  return [...SETS.values(), ...room.custom.values()].map(s => ({ id: s.id, name: s.name, count: s.questions.length }));
}
function findSet(room, id) { return room.custom.get(id) || SETS.get(id); }
const tPub = t => ({ id: t.id, color: t.color, name: COLORS[t.color].name, presents: t.presents, roundWins: t.roundWins, tried: t.tried, connected: t.connected });

function hostView(room, withPin) {
  const showAnswer = room.phase === 'reveal';
  return {
    code: room.code, phase: room.phase, cfg: room.cfg, sets: setList(room),
    teams: room.teams.map(tPub), buzzedId: room.buzzedId, winners: room.winners,
    roundIdx: room.roundIdx, roundCount: room.cfg.rounds.length,
    roundName: (findSet(room, room.cfg.rounds[room.roundIdx]) || {}).name || '',
    qNum: room.qNum, qTotal: room.poolTotal || 0,
    q: room.q ? { text: room.q.text, type: room.q.type, answer: showAnswer ? room.q.answer : undefined } : null,
    pin: withPin ? room.pin : undefined,
  };
}
function remoteView(room) {
  const v = hostView(room, false);
  if (room.q) v.q.answer = room.q.answer;
  return v;
}
function playerView(room, t) {
  const now = Date.now();
  const lockMs = Math.max(0, (t.lockUntil || 0) - now);
  return {
    code: room.code, phase: room.phase, me: tPub(t), buzzedId: room.buzzedId, lockMs,
    canBuzz: room.phase === 'open' && !t.tried && lockMs === 0 && t.connected,
  };
}
function broadcast(room) {
  room.touched = Date.now();
  io.to('host:' + room.code).emit('state', hostView(room, true));
  io.to('remote:' + room.code).emit('state', remoteView(room));
  for (const t of room.teams) if (t.sid) io.to(t.sid).emit('state', playerView(room, t));
}
const fx = (room, type, data = {}) => io.to('host:' + room.code).emit('fx', { t: type, ...data });

// ---------- game flow ----------
function startGame(room) {
  if (room.teams.length < 2 || room.phase !== 'lobby') return;
  room.cfg.rounds = room.cfg.rounds.filter(id => findSet(room, id));
  if (!room.cfg.rounds.length) return;
  room.teams.forEach(t => { t.roundWins = 0; t.presents = 0; });
  room.roundIdx = 0;
  startRound(room);
}
function startRound(room) {
  clearTimers(room);
  const set = findSet(room, room.cfg.rounds[room.roundIdx]);
  room.pool = shuffle(set.questions);
  room.poolTotal = room.pool.length;
  room.qNum = 0; room.q = null; room.buzzedId = null; room.winners = [];
  room.teams.forEach(t => { t.presents = 0; t.tried = false; });
  room.phase = 'roundIntro';
  broadcast(room);
  later(room, ROUND_INTRO_MS, () => nextQuestion(room));
}
function nextQuestion(room) {
  clearTimers(room);
  if (!room.pool.length) return endRound(room, null);
  const q = room.pool.shift();
  const anyPresents = room.teams.some(t => t.presents > 0);
  room.q = { ...q, type: q.type || (anyPresents && Math.random() < room.cfg.snowballChance ? 'snowball' : 'present') };
  room.qNum++;
  room.buzzedId = null;
  room.teams.forEach(t => { t.tried = false; });
  room.phase = 'reading';
  fx(room, 'question');
  broadcast(room);
  const d = room.cfg.openDelay;
  if (d === 0) openBuzzers(room);
  else if (d > 0) later(room, d, () => openBuzzers(room));
}
function openBuzzers(room) {
  if (room.phase !== 'reading') return;
  room.phase = 'open';
  fx(room, 'open');
  broadcast(room);
}
function endRound(room, winnerIds) {
  clearTimers(room);
  if (!winnerIds) {
    const max = Math.max(0, ...room.teams.map(t => t.presents));
    winnerIds = max > 0 ? room.teams.filter(t => t.presents === max).map(t => t.id) : [];
  }
  room.teams.forEach(t => { if (winnerIds.includes(t.id)) t.roundWins++; });
  room.winners = winnerIds;
  room.phase = 'roundEnd';
  room.buzzedId = null;
  room.nextOkAt = Date.now() + 2500;
  fx(room, 'roundWon', { winners: winnerIds, delay: 1300 });
  broadcast(room);
}
function finishGame(room) {
  clearTimers(room);
  const max = Math.max(0, ...room.teams.map(t => t.roundWins));
  room.winners = max > 0 ? room.teams.filter(t => t.roundWins === max).map(t => t.id) : [];
  room.phase = 'final';
  fx(room, 'final', { winners: room.winners });
  broadcast(room);
}
function buzz(room, t) {
  const now = Date.now();
  if (room.phase === 'reading') { t.lockUntil = now + EARLY_LOCKOUT_MS; broadcast(room); return; }
  if (room.phase !== 'open' || t.tried || now < (t.lockUntil || 0) || room.buzzedId != null) return;
  room.buzzedId = t.id;
  room.phase = 'buzzed';
  fx(room, 'buzz', { team: t.id });
  broadcast(room);
}
function judge(room, correct) {
  if (room.phase !== 'buzzed') return;
  const t = room.teams.find(x => x.id === room.buzzedId);
  if (!t) return;
  if (correct) {
    if (room.q.type === 'snowball') {
      const others = room.teams.filter(x => x.id !== t.id && x.presents > 0);
      const max = Math.max(0, ...others.map(x => x.presents));
      const target = others.length ? rnd(others.filter(x => x.presents === max)) : null;
      if (target) target.presents--;
      room.nextOkAt = Date.now() + SNOWBALL_LOCK_MS;
      room.phase = 'reveal';
      fx(room, 'snowball', { from: t.id, to: target ? target.id : null });
      broadcast(room);
    } else {
      t.presents++;
      fx(room, 'correct', { team: t.id });
      if (t.presents >= room.cfg.goal) return endRound(room, [t.id]);
      room.phase = 'reveal';
      room.nextOkAt = Date.now() + 900;
      broadcast(room);
    }
  } else {
    t.tried = true;
    room.buzzedId = null;
    room.phase = 'wrong';
    fx(room, 'wrong', { team: t.id });
    broadcast(room);
    later(room, WRONG_PAUSE_MS, () => {
      if (room.phase !== 'wrong') return;
      if (room.teams.some(x => !x.tried)) { room.phase = 'open'; fx(room, 'open'); }
      else room.phase = 'reveal';
      broadcast(room);
    });
  }
}
function action(room, type) {
  const now = Date.now();
  switch (type) {
    case 'correct': return judge(room, true);
    case 'incorrect': return judge(room, false);
    case 'next':
      if (room.phase === 'reading') return openBuzzers(room);
      if (now < room.nextOkAt) return;
      if (room.phase === 'roundIntro' || room.phase === 'reveal') return nextQuestion(room);
      if (room.phase === 'roundEnd') {
        room.roundIdx++;
        return room.roundIdx < room.cfg.rounds.length ? startRound(room) : finishGame(room);
      }
      if (room.phase === 'final') return backToLobby(room);
      return;
    case 'skip':
      if (['reading', 'open', 'buzzed', 'wrong'].includes(room.phase)) return nextQuestion(room);
      return;
    case 'lobby': return backToLobby(room);
  }
}
function backToLobby(room) {
  clearTimers(room);
  room.phase = 'lobby'; room.q = null; room.buzzedId = null; room.winners = []; room.roundIdx = 0;
  room.teams.forEach(t => { t.presents = 0; t.roundWins = 0; t.tried = false; });
  fx(room, 'lobby');
  broadcast(room);
}

// ---------- sockets ----------
function baseUrl(socket) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const h = socket.handshake.headers;
  const proto = (h['x-forwarded-proto'] || 'http').split(',')[0];
  return `${proto}://${h['x-forwarded-host'] || h.host}`;
}
io.on('connection', socket => {
  let room = null, role = null, team = null;

  const hostAck = async (ack, resumed) => {
    const base = baseUrl(socket);
    const joinUrl = `${base}/play?room=${room.code}`;
    const qr = await QRCode.toDataURL(joinUrl, { margin: 1, width: 360 });
    socket.join('host:' + room.code);
    role = 'host';
    ack && ack({ ok: true, code: room.code, pin: room.pin, joinUrl, qr, base, colors: COLORS, resumed: !!resumed });
    broadcast(room);
  };
  socket.on('host:create', async (_, ack) => { room = createRoom(); await hostAck(ack); });
  socket.on('host:resume', async ({ code, pin } = {}, ack) => {
    const r = rooms.get(String(code || '').toUpperCase());
    if (!r || r.pin !== String(pin)) return ack && ack({ ok: false });
    room = r; await hostAck(ack, true);
  });
  socket.on('remote:join', ({ code, pin } = {}, ack) => {
    const r = rooms.get(String(code || '').toUpperCase());
    if (!r || r.pin !== String(pin).trim()) return ack && ack({ ok: false });
    room = r; role = 'remote'; socket.join('remote:' + room.code);
    ack && ack({ ok: true, colors: COLORS });
    broadcast(room);
  });
  socket.on('player:join', ({ code, color, token } = {}, ack) => {
    const r = rooms.get(String(code || '').toUpperCase());
    if (!r) return ack && ack({ ok: false, error: 'room' });
    let t = token && r.teams.find(x => x.token === token);
    if (!t) {
      if (r.phase !== 'lobby') return ack && ack({ ok: false, error: 'started' });
      if (!(color >= 0 && color < COLORS.length) || r.teams.some(x => x.color === color)) return ack && ack({ ok: false, error: 'taken', taken: r.teams.map(x => x.color) });
      t = { id: teamSeq++, color, token: Math.random().toString(36).slice(2) + Date.now().toString(36), presents: 0, roundWins: 0, tried: false, lockUntil: 0 };
      r.teams.push(t);
      r.teams.sort((a, b) => a.color - b.color);
    }
    if (t.sid && t.sid !== socket.id) io.to(t.sid).emit('kicked');
    t.sid = socket.id; t.connected = true;
    room = r; role = 'player'; team = t;
    ack && ack({ ok: true, token: t.token, color: t.color, colors: COLORS });
    broadcast(room);
  });
  socket.on('player:colors', ({ code } = {}, ack) => {
    const r = rooms.get(String(code || '').toUpperCase());
    ack && ack(r ? { ok: true, taken: r.teams.map(x => x.color), phase: r.phase, colors: COLORS } : { ok: false });
  });
  socket.on('player:buzz', () => { if (role === 'player' && room && team) buzz(room, team); });

  socket.on('host:config', cfg => {
    if (role !== 'host' || !room || room.phase !== 'lobby' || !cfg) return;
    const c = room.cfg;
    if (Number.isInteger(cfg.goal)) c.goal = Math.min(6, Math.max(1, cfg.goal));
    if ([-1, 0, 2000, 4000].includes(cfg.openDelay)) c.openDelay = cfg.openDelay;
    if (typeof cfg.snowballChance === 'number') c.snowballChance = Math.min(0.8, Math.max(0, cfg.snowballChance));
    if (Array.isArray(cfg.rounds)) c.rounds = cfg.rounds.filter(id => findSet(room, id)).slice(0, 12);
    broadcast(room);
  });
  socket.on('host:addSet', ({ name, csv } = {}, ack) => {
    if (role !== 'host' || !room) return;
    const id = 'custom-' + (room.custom.size + 1);
    const s = parseSet(id, String(name || 'My questions').replace(/\.[a-z]+$/i, '').slice(0, 40), String(csv || ''));
    if (!s) return ack && ack({ ok: false });
    room.custom.set(id, s);
    ack && ack({ ok: true, id, count: s.questions.length });
    broadcast(room);
  });
  socket.on('host:start', () => { if (role === 'host' && room) startGame(room); });
  socket.on('host:kick', id => {
    if (role !== 'host' || !room || room.phase !== 'lobby') return;
    const t = room.teams.find(x => x.id === id);
    if (t) { if (t.sid) io.to(t.sid).emit('kicked'); room.teams = room.teams.filter(x => x !== t); broadcast(room); }
  });
  socket.on('act', type => { if ((role === 'host' || role === 'remote') && room) { action(room, String(type)); } });

  socket.on('disconnect', () => {
    if (role === 'player' && team && team.sid === socket.id) { team.connected = false; team.sid = null; if (room) broadcast(room); }
  });
});

// forget games nobody has touched for 4 hours
setInterval(() => { const cutoff = Date.now() - 4 * 3600e3; for (const [c, r] of rooms) if (r.touched < cutoff) { clearTimers(r); rooms.delete(c); } }, 10 * 60e3);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Christmas Quiz running on port ' + PORT));
