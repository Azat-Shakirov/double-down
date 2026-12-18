'use strict';
// Online rooms. Store-agnostic: every function takes a `store` ({get, cas}) so the same logic runs on Upstash Redis
// (production), an in-memory Map (local server, tests). The server is the only place the game is replayed:
// clients never see the seed or the answers list, only a per-player view (see viewFor).
const crypto = require('node:crypto');
const E = require('./engine.js');

const ONLINE_CFG = { noTaxCheat: true, cheatByClass: { poor: { rate: 0.25, govRate: 0.2 }, rich: { rate: 0.25, govRate: 0.2 } } };
const BOTNAMES = ['Ada Bot', 'Bo Bot', 'Cy Bot', 'Di Bot', 'Eli Bot', 'Fay Bot'];
const MAX_SEATS = 6, MIN_SEATS = 2;
const T = {                       // idle limits in ms; "away" = tab closed or already missed a turn
  turn: 90000, turnAway: 30000, other: 45000, otherAway: 8000, presence: 20000, seenWrite: 10000,
};
const OFF_TURN = new Set(['claim', 'sell', 'audit']);   // decisions that arrive during someone else's turn
const MAX_MISSED = 3;             // consecutive missed turns before the player goes bankrupt
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ';

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newToken = () => crypto.randomBytes(18).toString('hex');
const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
const cleanName = (s, fallback) => {
  const n = String(s == null ? '' : s).replace(/[\u0000-\u001f<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  return n || fallback;
};
const defaultCls = (i) => (i % 2 ? 'rich' : 'poor');
class Fail extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (code, msg) => { throw new Fail(code, msg); };

// ---------------------------------------------------------------- replay cache (per server instance)
const cache = new Map();
function game(room) {
  const key = room.code + ':' + room.seed.slice(0, 8) + ':' + room.answers.length + ':' + room.seats.map((s) => s.kind + s.name + s.cls).join('|');
  let g = cache.get(key);
  if (!g) {
    const meta = { humans: room.seats.map((s) => s.kind === 'human'), names: room.seats.map((s) => s.name) };
    g = E.replay(ONLINE_CFG, room.seats.map((s) => s.cls), parseInt(room.seed.slice(0, 8), 16), meta, room.answers);
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    cache.set(key, g);
  }
  return g;
}

// ---------------------------------------------------------------- store helpers
async function load(store, code) {
  const room = await store.get(String(code || '').toUpperCase());
  if (!room) fail(404, 'No room with that code. Check it and try again.');
  return room;
}
// read-modify-write with optimistic concurrency: fn mutates a fresh copy; if someone else wrote first, re-read and redo.
async function update(store, code, fn) {
  for (let tries = 0; tries < 8; tries++) {
    const room = await load(store, code);
    const ctx = { bump: true, skip: false };           // bump: clients must refetch (v changes). skip: nothing changed, do not write.
    const out = fn(room, ctx);
    if (ctx.skip) return { room, out };
    room.rev++; if (ctx.bump) room.v++;
    if (await store.cas(room.code, room, room.rev - 1)) return { room, out };
  }
  fail(409, 'The room is busy, try again.');
}
function seatOf(room, token) {
  if (!token) return -1;
  const h = sha(token);
  return room.seats.findIndex((s) => s.kind === 'human' && s.hash === h);
}

// ---------------------------------------------------------------- the view a player may see
function sanitize(S, seat, over) {
  const level = S.level.map((l, i) => (over || S.owner[i] === seat ? l : 0));
  const filtered = S.log.filter((l) => !l.priv || l.p === seat || over);
  const tail = filtered.slice(-150);
  const players = S.players.map((p) => ({ id: p.id, name: p.name, cls: p.cls, cash: p.cash, pos: p.pos, prison: p.prison, bankrupt: p.bankrupt,
    passes: p.passes, human: p.human, govRounds: p.govRounds }));
  const out = { round: S.round, cfg: { rounds: S.cfg.rounds, strikeLimit: S.cfg.strikeLimit }, players, owner: S.owner, level, gov: S.gov, strikes: S.strikes,
    policies: S.policies, last: S.last || null, log: tail, logOff: filtered.length - tail.length, stats: { caught: 0, strikes: 0, taxIncome: S.stats.taxIncome } };
  if (over) { out.stats = S.stats; out.result = S.result; }
  return out;
}
function deadlineFor(room, pending, now) {
  const s = room.seats[pending.pid];
  const away = s.missed > 0 || now - s.lastSeen > T.presence;
  const own = pending.type === 'turn';
  const base = pending.timer ? pending.timer * 1000 : (own ? T.turn : T.other);      // rent claims (30 s) and disputes (20 s) carry their own timer
  return room.pendingSince + (away ? Math.min(base, own ? T.turnAway : T.otherAway) : base);
}
function viewFor(room, seat, now) {
  const base = { ok: true, v: room.v, now, code: room.code, phase: room.phase, seat, host: seat === room.host, hostSeat: room.host,
    seats: room.seats.map((s, i) => ({ name: s.name, kind: s.kind, cls: s.cls, me: i === seat, connected: s.kind === 'human' && now - s.lastSeen < T.presence * 2, missed: s.missed || 0, out: !!s.out })) };
  if (room.phase === 'lobby') return base;
  const g = game(room), over = room.phase === 'over';
  base.S = sanitize(g.S, seat, over);
  base.maxMissed = MAX_MISSED; base.n = room.answers.length;
  if (g.pending) {
    const p = g.pending;
    base.deadline = deadlineFor(room, p, now);
    base.pending = p.pid === seat ? { type: p.type, pid: p.pid, prompt: p.prompt, tile: p.tile, owed: p.owed, claim: p.claim, card: p.card, options: p.options, timer: p.timer }
      : { type: 'wait', pid: p.pid, prompt: 'Waiting for ' + room.seats[p.pid].name + '.', options: [], timer: p.timer, tile: p.tile };
    base.pendingType = p.type;
  }
  return base;
}

// ---------------------------------------------------------------- idle handling (lazy: runs whenever anyone talks to the server)
function tickRoom(room, now) {
  let changed = false;
  for (let guard = 0; guard < 80 && room.phase === 'playing'; guard++) {
    const { pending } = game(room);
    if (!pending) { room.phase = 'over'; changed = true; break; }
    const seat = room.seats[pending.pid];
    const isTurn = pending.type === 'turn';
    if (isTurn) seat.autoTurn = false;                                   // a new turn of their own: give the human a chance again
    let answer = null;
    if (!isTurn && seat.autoTurn) answer = 'auto';                       // finishing a turn that was already taken over
    else if (now >= deadlineFor(room, pending, now)) {
      if (isTurn) { seat.missed = (seat.missed || 0) + 1; if (seat.missed >= MAX_MISSED) { answer = 'forfeit'; seat.out = true; } else { answer = 'auto'; seat.autoTurn = true; } }
      else answer = 'auto';
    }
    if (!answer) break;
    room.answers.push(answer); room.pendingSince = now; changed = true;
  }
  if (room.phase === 'playing' && !game(room).pending) { room.phase = 'over'; changed = true; }
  return changed;
}

// ---------------------------------------------------------------- operations
const OPS = {
  async create(store, b, now) {
    const name = cleanName(b.name, 'Host');
    const token = newToken();
    for (let i = 0; i < 20; i++) {
      const code = newCode();
      const seats = Array.from({ length: 4 }, (_, k) => k === 0 ? { kind: 'human', name, cls: 'poor', hash: sha(token), missed: 0, lastSeen: now }
        : { kind: 'open', name: '', cls: defaultCls(k), missed: 0, lastSeen: 0 });
      const room = { code, v: 1, rev: 1, phase: 'lobby', host: 0, seats, seed: crypto.randomBytes(8).toString('hex'), answers: [], pendingSince: now, createdAt: now };
      if (await store.cas(code, room, 0)) return { ok: true, code, token, seat: 0 };
    }
    fail(503, 'Could not allocate a room code, try again.');
  },

  async join(store, b, now) {
    const code = String(b.code || '').toUpperCase();
    let token = b.token || null;
    const { room, out } = await update(store, code, (room) => {
      const have = seatOf(room, token);
      if (have >= 0) { room.seats[have].lastSeen = now; return have; }                  // rejoin on the same device
      if (room.phase !== 'lobby') fail(403, 'That game has already started.');
      const i = room.seats.findIndex((s) => s.kind === 'open');
      if (i < 0) fail(403, 'The room is full.');
      token = newToken();
      const used = new Set(room.seats.filter((s) => s.kind !== 'open').map((s) => s.name));
      let name = cleanName(b.name, 'Player ' + (i + 1)); const base = name; let k = 2;
      while (used.has(name)) name = base.slice(0, 11) + ' ' + k++;
      room.seats[i] = { kind: 'human', name, cls: room.seats[i].cls, hash: sha(token), missed: 0, lastSeen: now };
      return i;
    });
    return { ok: true, code: room.code, token, seat: out };
  },

  async state(store, b, now) {
    let room = await load(store, b.code);
    if (seatOf(room, b.token) < 0) fail(401, 'You are not in this room (anymore).');
    const stale = now - room.seats[seatOf(room, b.token)].lastSeen > T.seenWrite;
    // Dry run on a copy: only when a timeout would fire (or presence is stale) do we pay for a second read and a write.
    const probe = JSON.parse(JSON.stringify(room));
    const wouldTick = room.phase === 'playing' && tickRoom(probe, now);
    if (wouldTick || stale) {
      try {
        const r = await update(store, room.code, (rm, ctx) => {
          const s = seatOf(rm, b.token); if (s < 0) fail(401, 'You are not in this room (anymore).');
          if (stale) rm.seats[s].lastSeen = now;
          const changed = rm.phase === 'playing' ? tickRoom(rm, now) : false;
          ctx.bump = changed; ctx.skip = !changed && !stale;
          return changed;
        });
        room = r.room;
      } catch (e) { if (e instanceof Fail && e.code === 401) throw e; room = await load(store, b.code); }
    }
    const seat = seatOf(room, b.token);
    if (seat < 0) fail(401, 'You are not in this room (anymore).');
    if (b.v === room.v) return { ok: true, unchanged: true, v: room.v, now };
    return viewFor(room, seat, now);
  },

  async config(store, b, now) {
    const { room } = await update(store, b.code, (room) => {
      const me = seatOf(room, b.token); if (me < 0) fail(401, 'You are not in this room.');
      if (me !== room.host) fail(403, 'Only the host can change the table.');
      if (room.phase !== 'lobby') fail(403, 'The game has started.');
      if (b.n != null) {
        const n = Math.max(MIN_SEATS, Math.min(MAX_SEATS, parseInt(b.n, 10) || room.seats.length));
        while (room.seats.length < n) room.seats.push({ kind: 'open', name: '', cls: defaultCls(room.seats.length), missed: 0, lastSeen: 0 });
        if (room.seats.length > n) {
          if (room.seats.slice(n).some((s) => s.kind === 'human')) fail(409, 'Remove the players in the last seats first (set them to Bot).');
          room.seats.length = n;
        }
      }
      if (b.seat != null) {
        const i = parseInt(b.seat, 10), s = room.seats[i]; if (!s) fail(400, 'No such seat.');
        if (b.kind === 'bot' || b.kind === 'open') {
          if (i === room.host) fail(400, 'The host keeps seat 1.');
          room.seats[i] = { kind: b.kind, name: b.kind === 'bot' ? BOTNAMES[i] : '', cls: b.cls === 'rich' || b.cls === 'poor' ? b.cls : s.cls, missed: 0, lastSeen: 0 };
        } else if ((b.cls === 'poor' || b.cls === 'rich') && s.kind !== 'human') s.cls = b.cls;     // humans choose their own class
      }
    });
    return { ok: true, v: room.v };
  },

  async setme(store, b, now) {
    await update(store, b.code, (room) => {
      const me = seatOf(room, b.token); if (me < 0) fail(401, 'You are not in this room.');
      if (room.phase !== 'lobby') fail(403, 'The game has started.');
      if (b.cls === 'poor' || b.cls === 'rich') room.seats[me].cls = b.cls;
      if (b.name != null) {
        let name = cleanName(b.name, room.seats[me].name); const base = name; let k = 2;
        while (room.seats.some((s, i) => i !== me && s.kind !== 'open' && s.name === name)) name = base.slice(0, 11) + ' ' + k++;
        room.seats[me].name = name;
      }
    });
    return { ok: true };
  },

  async leave(store, b, now) {
    await update(store, b.code, (room) => {
      const me = seatOf(room, b.token); if (me < 0) return;
      if (room.phase !== 'lobby') { room.seats[me].lastSeen = 0; return; }           // mid-game: the seat just goes idle and the bot rule applies
      if (me === room.host) fail(400, 'The host cannot leave the lobby.');
      room.seats[me] = { kind: 'open', name: '', cls: defaultCls(me), missed: 0, lastSeen: 0 };
    });
    return { ok: true };
  },

  async start(store, b, now) {
    const { room } = await update(store, b.code, (room) => {
      const me = seatOf(room, b.token); if (me < 0) fail(401, 'You are not in this room.');
      if (me !== room.host) fail(403, 'Only the host can start the game.');
      if (room.phase !== 'lobby') fail(403, 'Already started.');
      room.seats.forEach((s, i) => { if (s.kind === 'open') room.seats[i] = { kind: 'bot', name: BOTNAMES[i], cls: s.cls, missed: 0, lastSeen: 0 }; });
      room.phase = 'playing'; room.pendingSince = now; room.answers = []; room.seed = crypto.randomBytes(8).toString('hex');
      room.seats.forEach((s) => { s.missed = 0; s.autoTurn = false; s.out = false; if (s.kind === 'human') s.lastSeen = now; });
      tickRoom(room, now);                                                           // a game with only bots ends at once
    });
    return { ok: true, v: room.v };
  },

  async act(store, b, now) {
    const { room, out } = await update(store, b.code, (room) => {
      const me = seatOf(room, b.token); if (me < 0) fail(401, 'You are not in this room.');
      if (room.phase !== 'playing') fail(409, 'The game is not running.');
      tickRoom(room, now);
      if (room.phase !== 'playing') return { stale: true };
      const { pending } = game(room);
      if (b.n !== room.answers.length || !pending || pending.pid !== me) return { stale: true };          // screen was out of date
      const id = String(b.answer);
      if (!E.validAnswer(pending, id)) fail(400, 'That option is not available.');
      room.answers.push(id); room.pendingSince = now;
      const s = room.seats[me]; s.missed = 0; s.autoTurn = false; s.lastSeen = now;
      tickRoom(room, now);
      return { stale: false };
    });
    return Object.assign({ ok: true, v: room.v }, out);
  },
};

// ---------------------------------------------------------------- abuse protection
// Everything here runs BEFORE the room is read, so junk traffic costs as few Redis commands as possible.
const CODE_RE = new RegExp('^[' + CODE_CHARS + ']{5}$'), TOKEN_RE = /^[0-9a-f]{36}$/;
const LIMITS = { create: { max: 10, windowSec: 600 }, join: { max: 40, windowSec: 600 } };   // per IP; generous so a classroom behind one IP works
function precheck(body) {
  if (!body || typeof body !== 'object' || !OPS[body.op]) fail(400, 'Unknown request.');
  if (body.op !== 'create') {
    body.code = String(body.code || '').toUpperCase();
    if (!CODE_RE.test(body.code)) fail(404, 'No room with that code. Check it and try again.');
    if (body.op !== 'join' && !TOKEN_RE.test(String(body.token || ''))) fail(401, 'You are not in this room (anymore).');
    if (body.op === 'join' && body.token != null && !TOKEN_RE.test(String(body.token))) body.token = null;
  }
}
async function throttle(store, op, ctx) {
  const lim = LIMITS[op];
  if (!lim || !ctx || !ctx.ip || !store.hit) return;
  const n = await store.hit('dd:rl:' + op + ':' + sha(ctx.ip).slice(0, 16), lim.windowSec);
  if (n > lim.max) fail(429, 'Too many attempts from this network. Wait a few minutes and try again.');
}

// ---------------------------------------------------------------- entry point shared by Vercel and the local server
async function handle(store, body, now, ctx) {
  now = now || Date.now();
  try {
    precheck(body);
    await throttle(store, body.op, ctx);
    return { status: 200, json: await OPS[body.op](store, body, now) };
  } catch (e) {
    if (e instanceof Fail) return { status: e.code, json: { ok: false, error: e.message } };
    if (e instanceof E.NeedInput) return { status: 500, json: { ok: false, error: 'internal' } };
    console.error('room error', e && e.stack || e);
    return { status: 500, json: { ok: false, error: 'Server error.' } };
  }
}

module.exports = { LIMITS, sanitize, handle, ONLINE_CFG, T, MAX_MISSED, BOTNAMES, viewFor, tickRoom, game };
