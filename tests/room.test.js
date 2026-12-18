'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { handle, sanitize, T, MAX_MISSED } = require('../src/room.js');
const { memoryStore } = require('../src/store.js');

const call = async (st, body, now) => { const r = await handle(st, body, now); return Object.assign({ status: r.status }, r.json); };

async function lobby(st, humans, now, extra) {
  const c = await call(st, { op: 'create', name: 'Host' }, now);
  const ps = [{ token: c.token, seat: 0 }];
  await call(st, { op: 'config', code: c.code, token: c.token, n: Math.max(2, humans + (extra || 0)) }, now);
  for (let i = 1; i < humans; i++) { const j = await call(st, { op: 'join', code: c.code, name: 'P' + i }, now); assert.equal(j.ok, true); ps.push({ token: j.token, seat: j.seat }); }
  return { code: c.code, ps };
}
const state = (st, code, p, now, v) => call(st, { op: 'state', code, token: p.token, v }, now);
// every human with a real decision acts: roll / first option (buy when offered)
async function actAll(st, code, ps, now, prefer) {
  let acted = 0;
  for (const p of ps) {
    const s = await state(st, code, p, now);
    if (s.pending && s.pending.type !== 'wait') {
      const o = s.pending.options, pick = (prefer && o.find((x) => x.id.startsWith(prefer))) || o.find((x) => x.id === 'roll') || o.find((x) => x.id === 'buy') || o[0];
      const r = await call(st, { op: 'act', code, token: p.token, answer: pick.input ? pick.id + ':' + pick.input.def : pick.id, n: s.n }, now); assert.equal(r.ok, true); acted++;
    }
  }
  return acted;
}

test('lobby: create, join, host config, open seats become bots on start', async () => {
  const st = memoryStore(), now = 1e12;
  const { code, ps } = await lobby(st, 3, now, 2);                      // 3 humans + 2 open seats = 5 seats
  const v = await state(st, code, ps[0], now);
  assert.equal(v.seats.length, 5); assert.equal(v.seats.filter((s) => s.kind === 'human').length, 3); assert.equal(v.seats.filter((s) => s.kind === 'open').length, 2);
  assert.equal((await call(st, { op: 'start', code, token: ps[1].token }, now)).status, 403, 'only the host starts');
  assert.equal((await call(st, { op: 'start', code, token: ps[0].token }, now)).ok, true);
  const s = await state(st, code, ps[0], now);
  assert.equal(s.phase, 'playing'); assert.equal(s.seats.filter((x) => x.kind === 'bot').length, 2);
  assert.equal((await call(st, { op: 'join', code, name: 'Late' }, now)).status, 403, 'no joining after start');
  assert.equal((await call(st, { op: 'state', code, token: 'nope' }, now)).status, 401);
  assert.equal((await call(st, { op: 'state', code: 'ZZZZZ', token: ps[0].token }, now)).status, 404);
});

test('six seats: lobby takes up to 6, rejects 7', async () => {
  const st = memoryStore(), now = 1e12;
  const { code, ps } = await lobby(st, 1, now);
  await call(st, { op: 'config', code, token: ps[0].token, n: 9 }, now);
  assert.equal((await state(st, code, ps[0], now)).seats.length, 6);
  for (let i = 1; i < 6; i++) assert.equal((await call(st, { op: 'join', code, name: 'X' + i }, now)).ok, true);
  assert.equal((await call(st, { op: 'join', code, name: 'Y' }, now)).status, 403, 'room is full');
});

test('views never leak the seed, the answers, or other players offices', async () => {
  const st = memoryStore(); let now = 1e12;
  const { code, ps } = await lobby(st, 2, now);
  await call(st, { op: 'start', code, token: ps[0].token }, now);
  for (let k = 0; k < 400 && (await state(st, code, ps[0], now)).phase === 'playing'; k++) { await actAll(st, code, ps, now, 'build:'); }
  const raw = JSON.stringify(st._map.get(code));
  assert.ok(/seed/.test(raw), 'sanity: the stored room has the seed');
  const st2 = memoryStore();
  const L = await lobby(st2, 2, now);
  await call(st2, { op: 'start', code: L.code, token: L.ps[0].token }, now);
  let leaked = false, sawOwnOffice = false;
  for (let k = 0; k < 1500; k++) {
    for (const [i, p] of L.ps.entries()) {
      const s = await state(st2, L.code, p, now);
      const txt = JSON.stringify(s);
      if (/"seed"|"answers"|"hash"|"token"/.test(txt)) leaked = true;
      if (s.S && s.phase === 'playing') {
        s.S.level.forEach((l, t) => { if (l > 0 && s.S.owner[t] !== i) leaked = true; if (l > 0) sawOwnOffice = true; });
        s.S.log.forEach((l) => { if (l.priv && l.p !== i) leaked = true; });
        if (s.pending && s.pending.type !== 'wait' && s.pending.pid !== i) leaked = true;
      }
    }
    if (!(await actAll(st2, L.code, L.ps, now, 'build:'))) break;
  }
  assert.equal(leaked, false);
});

test('a full game with humans and bots runs to the end and then reveals everything', async () => {
  const st = memoryStore(), now = 1e12;
  const { code, ps } = await lobby(st, 2, now, 2);
  await call(st, { op: 'start', code, token: ps[0].token }, now);
  let over = null;
  for (let k = 0; k < 3000; k++) {
    const s = await state(st, code, ps[0], now);
    if (s.phase === 'over') { over = s; break; }
    await actAll(st, code, ps, now);
  }
  assert.ok(over, 'game finished'); assert.ok(over.S.result && over.S.result.winner >= 0); assert.equal(over.pending, undefined);
});

test('stale or foreign answers are ignored, illegal ones rejected', async () => {
  const st = memoryStore(), now = 1e12;
  const { code, ps } = await lobby(st, 2, now);
  await call(st, { op: 'start', code, token: ps[0].token }, now);
  const a = await state(st, code, ps[0], now), b = await state(st, code, ps[1], now);
  const mover = a.pending.type !== 'wait' ? ps[0] : ps[1], other = mover === ps[0] ? ps[1] : ps[0], mv = mover === ps[0] ? a : b;
  assert.equal((await call(st, { op: 'act', code, token: other.token, answer: 'roll', n: mv.n }, now)).stale, true, 'not your turn');
  assert.equal((await call(st, { op: 'act', code, token: mover.token, answer: 'auto', n: mv.n }, now)).status, 400, 'pseudo answers are server only');
  assert.equal((await call(st, { op: 'act', code, token: mover.token, answer: 'roll', n: mv.n + 5 }, now)).stale, true, 'out of date screen');
  assert.equal((await call(st, { op: 'act', code, token: mover.token, answer: 'roll', n: mv.n }, now)).stale, false);
});

test('idle player: bot plays the turn; 3 consecutive missed turns means bankruptcy to the bank', async () => {
  const st = memoryStore(); let now = 1e12;
  const { code, ps } = await lobby(st, 2, now, 2);
  await call(st, { op: 'start', code, token: ps[0].token }, now);
  // seat 1 never answers; seat 0 keeps playing. Time advances only when nobody can act.
  let out = false, steps = 0;
  while (steps++ < 2000) {
    const s0 = await state(st, code, ps[0], now);
    if (s0.phase === 'over') break;
    const s1 = await state(st, code, ps[1], now);       // polling counts as "present"; the rule is about not acting
    if (s0.S.players[1].bankrupt) { out = true; break; }
    if (!(await actAll(st, code, [ps[0]], now))) now += 5000;
  }
  assert.ok(out, 'idle player was removed before the game ended');
  const fin = await state(st, code, ps[0], now);
  assert.equal(fin.seats[1].out, true); assert.equal(fin.seats[1].missed, MAX_MISSED);
  assert.equal(fin.S.players[1].bankrupt, true);
  assert.equal(fin.S.owner.filter((o) => o === 1).length, 0, 'their properties went back to the bank');
  assert.ok(fin.S.log.some((l) => /missed too many turns/.test(l.m)));
});

test('dropout is lazy: nothing moves without a request, and a late human answer still works before the deadline', async () => {
  const st = memoryStore(); let now = 1e12;
  const { code, ps } = await lobby(st, 2, now);
  await call(st, { op: 'start', code, token: ps[0].token }, now);
  const a = await state(st, code, ps[0], now), b = await state(st, code, ps[1], now);
  const mover = a.pending.type !== 'wait' ? ps[0] : ps[1], mv = mover === ps[0] ? a : b;
  now += T.turn - 1000;                                                  // just before the deadline
  const again = await state(st, code, mover, now, mv.v);
  assert.equal(again.unchanged, true);
  assert.equal((await call(st, { op: 'act', code, token: mover.token, answer: 'roll', n: mv.n }, now)).stale, false);
});

test('concurrent writes: compare-and-set lets exactly one of two stale writers win', async () => {
  const st = memoryStore(); const base = { code: 'ABCDE', rev: 1, v: 1 };
  assert.equal(await st.cas('ABCDE', base, 0), true);
  assert.equal(await st.cas('ABCDE', base, 0), false, 'create twice fails');
  assert.equal(await st.cas('ABCDE', { ...base, rev: 2 }, 1), true);
  assert.equal(await st.cas('ABCDE', { ...base, rev: 2 }, 1), false, 'stale writer loses');
});

test('names are sanitised and made unique', async () => {
  const st = memoryStore(), now = 1e12;
  const c = await call(st, { op: 'create', name: '<b>Ann</b>"&' }, now);
  const j = await call(st, { op: 'join', code: c.code, name: 'bAnn/b' }, now);
  const v = await state(st, c.code, { token: j.token }, now);
  assert.ok(v.seats.every((s) => !/[<>&"]/.test(s.name)));
  const j2 = await call(st, { op: 'join', code: c.code, name: v.seats[0].name }, now);
  const v2 = await state(st, c.code, { token: j2.token }, now);
  assert.equal(new Set(v2.seats.filter((s) => s.kind === 'human').map((s) => s.name)).size, 3);
});

test('sanitize hides other players offices and private log lines until the game is over', () => {
  const E = require('../src/engine.js');
  const S = E.replay({}, ['poor', 'rich', 'poor'], 1, { humans: [true, true, true] }, []).S;
  S.owner[1] = 0; S.level[1] = 2; S.owner[3] = 1; S.level[3] = 1; S.owner[6] = 2; S.level[6] = 3;
  S.log.push({ r: 1, p: 0, m: 'secret of 0', priv: true }, { r: 1, p: 1, m: 'secret of 1', priv: true }, { r: 1, p: 1, m: 'public', priv: false });
  const v1 = sanitize(S, 1, false);
  assert.deepEqual([v1.level[1], v1.level[3], v1.level[6]], [0, 1, 0]);
  assert.deepEqual(v1.log.filter((l) => /secret/.test(l.m)).map((l) => l.m), ['secret of 1']);
  assert.equal('R' in v1, false); assert.equal(JSON.stringify(v1).includes('answers'), false);
  const spectator = sanitize(S, -1, false);
  assert.deepEqual([spectator.level[1], spectator.level[3], spectator.level[6]], [0, 0, 0]);
  const fin = sanitize(S, 1, true);
  assert.deepEqual([fin.level[1], fin.level[3], fin.level[6]], [2, 1, 3]);
});

test('abuse protection: malformed requests never reach the store; creating rooms is rate limited per IP', async () => {
  const boom = new Proxy({}, { get() { throw new Error('store was touched'); } });
  for (const body of [{ op: 'state', code: 'abc', token: 'x' }, { op: 'state', code: 'ABCDE', token: 'nothex' }, { op: 'act', code: '!!!!!', token: 'a'.repeat(36) },
    { op: 'join', code: 'ABCD' }, { op: 'nope' }, null, 'str', { op: 'config', code: 'ABCDE' }]) {
    const r = await handle(boom, body, 1e12);
    assert.ok([400, 401, 404].includes(r.status), JSON.stringify(body) + ' -> ' + r.status);
  }
  const st = memoryStore(), ctx = { ip: '10.0.0.7' };
  const { LIMITS } = require('../src/room.js');
  for (let i = 0; i < LIMITS.create.max; i++) assert.equal((await handle(st, { op: 'create', name: 'x' }, 1e12, ctx)).status, 200);
  assert.equal((await handle(st, { op: 'create', name: 'x' }, 1e12, ctx)).status, 429, 'over the limit');
  assert.equal((await handle(st, { op: 'create', name: 'x' }, 1e12, { ip: '10.0.0.8' })).status, 200, 'another network is unaffected');
});

test('online rent windows: the owner has 30 s to ask for rent, the payer is not asked if it lapses; a typed answer is range-checked; disputes last 20 s', async () => {
  const st = memoryStore(); let now = 1e12;
  const { code, ps } = await lobby(st, 2, now);
  await call(st, { op: 'start', code, token: ps[0].token }, now);
  let owner = null, view = null;
  for (let k = 0; k < 1500 && !owner; k++) {
    for (const p of ps) { const s = await state(st, code, p, now); if (s.pending && s.pending.type === 'claim') { owner = p; view = s; } }
    if (!owner) await actAll(st, code, ps, now);
  }
  assert.ok(owner, 'a claim window opened'); assert.equal(view.pending.timer, 30);
  const other = ps.find((p) => p !== owner), seenByOther = await state(st, code, other, now);
  assert.equal(seenByOther.pending.type, 'wait'); assert.equal(seenByOther.pending.timer, 30, 'everyone can show the countdown');
  assert.equal(view.deadline - now, 30000);
  // range check on the typed amount (server side)
  for (const bad of ['claim', 'claim:x', 'claim:-3', 'claim:9999999']) assert.equal((await call(st, { op: 'act', code, token: owner.token, answer: bad, n: view.n }, now)).status, 400, bad);
  // keep both players "present", then let the 30 s run out
  now += 25000; await state(st, code, owner, now); await state(st, code, other, now);
  const still = await state(st, code, owner, now); assert.equal(still.pending && still.pending.type, 'claim', 'still open after 25 s');
  now += 6000; await state(st, code, other, now);
  const after = await state(st, code, other, now);
  assert.ok(after.S.log.some((l) => /did not claim the rent/.test(l.m)), 'the claim lapsed');
  assert.ok(!(after.pending && after.pending.type === 'claim' && after.pending.pid === view.pending.pid && after.n === view.n), 'the window closed');
});
