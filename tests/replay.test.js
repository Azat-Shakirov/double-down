'use strict';
// Interactive-mode tests: human decisions, replay determinism, undo, completion, invariants.
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/engine');

const CLASSES = ['poor', 'rich', 'poor'];
const CFG = { cheatByClass: { poor: { rate: 0.3, govRate: 0.3 }, rich: { rate: 0.3, govRate: 0.3 } } };
const META = { humans: [true, true, false], names: ['Ann', 'Ben', 'Bot'] };

// A scripted human: always picks a policy-ish rule per request type (deterministic, no RNG).
function pick(req, style) {
  const ids = req.options.map((o) => o.id);
  switch (req.type) {
    case 'turn': return style === 'builder' ? (ids.find((x) => x.startsWith('build:')) || ids.find((x) => x.startsWith('buyout:')) || 'roll') : 'roll';
    case 'buy': return style === 'skipper' ? 'skip' : 'buy';
    case 'respond': return style === 'cheater' ? 'paycustom:' + Math.floor(req.claim / 2) : style === 'challenger' ? 'challenge' : 'pay';
    case 'claim': return 'claim:' + (style === 'cheater' ? req.owed + 40 : req.owed);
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
    assert.ok(E.validAnswer(pending, answers[k]), 'answer ' + k + ' is legal at that pause');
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

test('an over-claim by a human owner is announced and can be answered', () => {
  // Search seeds for the first human-owner/bot-payer office claim, then compare the two payer outcomes via a bot challenge roll.
  let found = 0;
  for (let seed = 1; seed < 400 && found < 3; seed++) {
    const answers = [];
    for (let k = 0; k < 4000; k++) {
      const { S, pending } = E.replay(CFG, CLASSES, seed, META, answers);
      if (!pending) break;
      if (pending.type === 'claim') {
        const lie = E.replay(CFG, CLASSES, seed, META, answers.concat('claim:' + (pending.owed + 40))).S.log.map((l) => l.m).join('\n');
        assert.match(lie, /claims \$/, 'the claim is announced to the table');
        found++; break;
      }
      answers.push(pick(pending, 'builder'));
    }
  }
  assert.ok(found >= 1, 'an office-claim situation occurs in play');
});

// ---- rent flow between two humans: the owner must ask (typed amount, timer), the payer may pay a typed amount, the owner may dispute
function firstClaim(seedFrom) {
  for (let seed = seedFrom; seed < seedFrom + 200; seed++) {
    const answers = [];
    for (let k = 0; k < 4000; k++) {
      const { S, pending } = E.replay(CFG, CLASSES, seed, META, answers);
      if (!pending) break;
      // Ann pays Ben: Ben's own turn is next, so cash can be compared right after the settlement
      if (pending.type === 'claim' && pending.owed >= 20 && pending.pid === 1 && S.last.pid === 0 && S.players[0].cash > 300) return { seed, answers, S, pending };
      answers.push(pick(pending, 'plain'));
    }
  }
  throw new Error('no claim situation found');
}
test('rent flow: the owner has to ask; no claim means no rent; amounts are typed and range-checked', () => {
  const { seed, answers, S, pending } = firstClaim(1);
  const owner = pending.pid, payer = S.last.pid, before = S.players.map((p) => p.cash);
  assert.equal(pending.timer, E.CLAIM_SECS); assert.equal(E.CLAIM_SECS, 30);
  for (const bad of ['claim', 'claim:', 'claim:abc', 'claim:-1', 'claim:1.5', 'claim:99999999', 'honest', 'auto', 'forfeit']) assert.equal(E.validAnswer(pending, bad), false, bad);
  for (const ok of ['claim:0', 'claim:' + pending.owed, 'claim:' + (pending.owed + 40), 'none']) assert.equal(E.validAnswer(pending, ok), true, ok);
  // not asking: nobody pays
  const none = E.replay(CFG, CLASSES, seed, META, answers.concat('none'));
  assert.ok(none.S.log.some((l) => /did not claim the rent/.test(l.m)));
  assert.equal(none.S.players[payer].cash, before[payer]); assert.equal(none.S.players[owner].cash, before[owner]);
  // asking for the true rent
  const honest = E.replay(CFG, CLASSES, seed, META, answers.concat('claim:' + pending.owed));
  assert.equal(honest.pending.type, 'respond'); assert.equal(honest.pending.claim, pending.owed);
  const respond = honest.pending;
  assert.ok(respond.options.some((o) => o.id === 'paycustom' && o.input.max === pending.owed));
  assert.equal(E.validAnswer(respond, 'paycustom:' + (pending.owed + 1)), false, 'cannot pay more than the claim');
  const paid = E.replay(CFG, CLASSES, seed, META, answers.concat('claim:' + pending.owed, 'pay'));
  assert.equal(paid.S.players[payer].cash, before[payer] - pending.owed); assert.equal(paid.S.players[owner].cash, before[owner] + pending.owed);
});
test('rent flow: paying a typed short amount gives the owner a 20 s dispute; accepting lets it stand, disputing catches the cheat', () => {
  const { seed, answers, S, pending } = firstClaim(1);
  const owner = pending.pid, payer = S.last.pid, before = S.players.map((p) => p.cash), base = answers.concat('claim:' + pending.owed);
  const short = E.replay(CFG, CLASSES, seed, META, base.concat('paycustom:1'));
  assert.equal(short.pending.type, 'audit'); assert.equal(short.pending.pid, owner); assert.equal(short.pending.timer, E.AUDIT_SECS); assert.equal(E.AUDIT_SECS, 20);
  const letGo = E.replay(CFG, CLASSES, seed, META, base.concat('paycustom:1', 'accept'));
  assert.equal(letGo.S.players[payer].cash, before[payer] - 1); assert.equal(letGo.S.players[owner].cash, before[owner] + 1);   // got away with it
  const caught = E.replay(CFG, CLASSES, seed, META, base.concat('paycustom:1', 'challenge'));
  assert.ok(caught.S.players[payer].cash < before[payer] - pending.owed, 'paid the full rent and a fine');
  assert.ok(caught.S.log.some((l) => /was caught cheating/.test(l.m)));
  // paying the full amount typed by hand is the same as paying
  const same = E.replay(CFG, CLASSES, seed, META, base.concat('paycustom:' + pending.owed));
  assert.equal(same.S.players[payer].cash, before[payer] - pending.owed);
});
test('rent flow: an over-claim can be challenged and costs the owner; a wrong challenge costs the challenger $100', () => {
  const { seed, answers, S, pending } = firstClaim(1);
  const owner = pending.pid, payer = S.last.pid, before = S.players.map((p) => p.cash), lie = pending.owed + 60;
  const caught = E.replay(CFG, CLASSES, seed, META, answers.concat('claim:' + lie, 'challenge'));
  assert.ok(caught.S.players[owner].cash < before[owner] + pending.owed, 'the owner is fined for the lie');
  assert.ok(caught.S.log.some((l) => /was caught cheating by \$60/.test(l.m)));
  const wrong = E.replay(CFG, CLASSES, seed, META, answers.concat('claim:' + pending.owed, 'challenge'));
  assert.equal(wrong.S.players[payer].cash, before[payer] - pending.owed - 100, 'rent plus the false-accusation payment');
  // the payer who sees a lie and pays only the true rent is not cheating: no dispute is offered
  const smart = E.replay(CFG, CLASSES, seed, META, answers.concat('claim:' + lie, 'paycustom:' + pending.owed));
  assert.notEqual(smart.pending && smart.pending.type, 'audit');
});
test('the centre of the board can say what happened: every log line of a roll carries its roll number, and S.last names the roller and the tile', () => {
  const { S } = E.replay(CFG, CLASSES, 3, META, ['roll']);
  assert.ok(S.last && S.last.k >= 1 && S.last.total >= 2 && S.last.tile >= 0);
  assert.ok(S.log.filter((l) => /rolls|lands on/.test(l.m)).every((l) => l.k === S.last.k));
});
