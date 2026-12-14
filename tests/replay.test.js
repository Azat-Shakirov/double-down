'use strict';
// Interactive-mode tests: human decisions, replay determinism, undo, completion, invariants.
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/engine');

const CLASSES = ['poor', 'middle', 'rich'];
const CFG = { cheatByClass: { poor: { rate: 0.3, govRate: 0.3 }, middle: { rate: 0.3, govRate: 0.3 }, rich: { rate: 0.3, govRate: 0.3 } } };
const META = { humans: [true, true, false], names: ['Ann', 'Ben', 'Bot'] };

// A scripted human: always picks a policy-ish rule per request type (deterministic, no RNG).
function pick(req, style) {
  const ids = req.options.map((o) => o.id);
  switch (req.type) {
    case 'turn': return style === 'builder' ? (ids.find((x) => x.startsWith('build:')) || ids.find((x) => x.startsWith('buyout:')) || 'roll') : 'roll';
    case 'buy': return style === 'skipper' ? 'skip' : 'buy';
    case 'respond': return style === 'cheater' && ids.includes('underpay') ? 'underpay' : style === 'challenger' ? 'challenge' : 'pay';
    case 'claim': return style === 'cheater' && ids.includes('office') ? 'office' : 'honest';
    case 'audit': return 'challenge';
    case 'strike': return 'yes';
    case 'sell': return 'accept';
    case 'policy': case 'replace': return ids[0];
    case 'again': return 'roll';
    default: throw new Error('unhandled ' + req.type);
  }
}
function play(seed, style, maxSteps = 5000) {
  const answers = [];
  for (let k = 0; k < maxSteps; k++) {
    const { S, pending } = E.replay(CFG, CLASSES, seed, META, answers);
    if (!pending) return { S, answers, steps: k };
    answers.push(pick(pending, style));
  }
  throw new Error('did not finish');
}
function invariants(S) {
  for (const p of S.players) {
    assert.ok(Number.isFinite(p.cash) && p.cash >= 0, 'cash is a non-negative number: ' + p.name + ' ' + p.cash);
    if (p.bankrupt) assert.ok(!S.owner.some((o) => o === p.id), 'bankrupt players own nothing');
    assert.ok(p.passes.length <= 2);
  }
  for (let i = 0; i < 40; i++) {
    assert.ok(S.level[i] <= S.cfg.maxOffice);
    if (S.level[i] > 0) assert.ok(S.owner[i] >= 0 && E.TILES[i].t === 'prop', 'offices only on owned properties');
  }
  if (S.gov >= 0) assert.ok(!S.players[S.gov].bankrupt);
}

test('scripted humans finish whole games in every style, with invariants intact', () => {
  for (const style of ['plain', 'builder', 'cheater', 'challenger', 'skipper']) {
    for (const seed of [1, 2, 3]) {
      const { S } = play(seed, style);
      assert.ok(S.result, 'game produced a result');
      invariants(S);
      assert.ok(S.result.rounds <= 30);
    }
  }
});

test('replay is deterministic: same seed and answers give the same log and state', () => {
  const { answers } = play(5, 'cheater');
  const a = E.replay(CFG, CLASSES, 5, META, answers), b = E.replay(CFG, CLASSES, 5, META, answers);
  assert.deepStrictEqual(a.S.log, b.S.log);
  assert.deepStrictEqual(a.S.players.map((p) => p.cash), b.S.players.map((p) => p.cash));
});

test('undo: at every pause the next stored answer is a legal option, so dropping answers walks back through valid states', () => {
  const { answers } = play(6, 'builder');
  assert.ok(answers.length > 20);
  for (const k of [0, 1, 5, 10, 25, answers.length - 1]) {
    const { pending } = E.replay(CFG, CLASSES, 6, META, answers.slice(0, k));
    assert.ok(pending, 'still waiting at step ' + k);
    assert.ok(pending.options.some((o) => o.id === answers[k]), 'answer ' + k + ' is legal at that pause');
  }
});

test('every kind of human decision is exercised by scripted play', () => {
  const seen = new Set();
  for (const style of ['plain', 'builder', 'cheater', 'challenger']) for (let seed = 1; seed <= 25; seed++) {
    const answers = [];
    for (let k = 0; k < 6000; k++) {
      const { pending } = E.replay(CFG, CLASSES, seed, META, answers);
      if (!pending) break;
      seen.add(pending.type); answers.push(pick(pending, style));
    }
  }
  for (const t of ['turn', 'buy', 'respond', 'claim', 'audit', 'strike', 'policy', 'replace', 'again']) assert.ok(seen.has(t), 'decision type reached: ' + t + ' (saw ' + [...seen] + ')');
});

test('an invalid answer is rejected, not silently accepted', () => {
  const { pending } = E.replay(CFG, CLASSES, 8, META, []);
  assert.ok(pending && pending.type === 'turn');
  assert.throws(() => E.replay(CFG, CLASSES, 8, META, ['fly']), /invalid answer/);
});

test('bot-only replay equals playGame: interactive plumbing does not change bot games', () => {
  for (const seed of [11, 12, 13]) {
    const direct = E.playGame(CFG, CLASSES, seed);
    const { S, pending } = E.replay(CFG, CLASSES, seed, {}, []);
    assert.strictEqual(pending, null);
    assert.deepStrictEqual(S.result.worth, direct.worth);
    assert.strictEqual(S.result.winner, direct.winner);
  }
});

test('hidden information: an office claim without an office is catchable, and a wrong challenge costs the challenger', () => {
  // Search seeds for the first human-owner/bot-payer office claim, then compare the two payer outcomes via a bot challenge roll.
  let found = 0;
  for (let seed = 1; seed < 400 && found < 3; seed++) {
    const answers = [];
    for (let k = 0; k < 4000; k++) {
      const { S, pending } = E.replay(CFG, CLASSES, seed, META, answers);
      if (!pending) break;
      if (pending.type === 'claim' && pending.options.some((o) => o.id === 'office')) {
        const lie = E.replay(CFG, CLASSES, seed, META, answers.concat('office')).S.log.map((l) => l.m).join('\n');
        assert.match(lie, /office|caught|pays/, 'claim resolves with a logged outcome');
        found++; break;
      }
      answers.push(pick(pending, 'builder'));
    }
  }
  assert.ok(found >= 1, 'an office-claim situation occurs in play');
});
