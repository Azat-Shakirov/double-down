'use strict';
// Rule fixes reported from play-testing: bankruptcy transfers, policy deck contents, prison and police corners.
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/engine');
const { setupGame, pay, land, KARMA, enact, govDraw, policyTile, policyPool, POL } = E._t;

const fresh = () => { const S = setupGame({}, ['poor', 'rich', 'middle'], 1, { names: ['A', 'B', 'C'] }); S.log = []; return S; };

test('bankrupt to a player: creditor takes the cash and the properties; offices are sold at half price first', () => {
  const S = fresh(), [a, b] = S.players;
  a.cash = 10; S.owner[1] = 0; S.owner[3] = 0; S.level[1] = 1;      // Starbucks Oregon + Washington, office on Oregon (cost 150)
  const bBefore = b.cash;
  assert.strictEqual(pay(S, a, 5000, b), false);
  assert.ok(a.bankrupt && a.cash === 0);
  assert.strictEqual(S.owner[1], 1); assert.strictEqual(S.owner[3], 1);
  assert.strictEqual(S.level[1], 0);
  assert.strictEqual(b.cash, bBefore + 10 + 75, 'creditor gets the debtor cash plus half the office cost');
  assert.match(S.log.map((l) => l.m).join('\n'), /B takes \$85 and 2 properties/);
});

test('a debt the debtor can cover by selling to the bank is paid that way and the debtor survives', () => {
  const S = fresh(), [a, b] = S.players;
  a.cash = 10; S.owner[1] = 0; S.owner[3] = 0;                        // two $60 properties, half price = $30 each
  assert.strictEqual(pay(S, a, 35, b), true);
  assert.ok(!a.bankrupt);
  assert.strictEqual(S.owner.filter((o) => o === 0).length, 1, 'one property had to be sold to the bank');
});

test('bankrupt to the bank: everything returns to the bank', () => {
  const S = fresh(), [a] = S.players;
  a.cash = 5; S.owner[1] = 0;
  pay(S, a, 5000, null);
  assert.ok(a.bankrupt); assert.strictEqual(S.owner[1], -1);
});

const withHuman = (answers) => { const S = setupGame({}, ['poor', 'rich', 'middle'], 3, { humans: [true, false, false], names: ['A', 'B', 'C'] }); S.log = []; S.answers = answers; S.ai = 0; return S; };

test('Policy tile draws a real policy that takes effect immediately; never more than two are in force', () => {
  const S = fresh(), p = S.players[0];
  const before = JSON.stringify(S.mods);
  for (let k = 0; k < 30; k++) {
    policyTile(S, p);
    assert.ok(S.policies.length <= 2, 'at most two policies in force');
    assert.strictEqual(new Set(S.policies.map((c) => c.id)).size, S.policies.length, 'no duplicates in force');
  }
  assert.strictEqual(S.policies.length, 2);
  assert.notStrictEqual(JSON.stringify(S.mods), before, 'mods rebuilt from the active policies');
});

test('with two policies in force the drawer chooses which one to replace', () => {
  const S = withHuman(['r0']);
  enact(S, { id: 'landSale' }, 1); enact(S, { id: 'toughOnCrime' }, 1);
  assert.deepStrictEqual(S.policies.map((c) => c.id), ['landSale', 'toughOnCrime']);
  enact(S, { id: 'welfare' }, 0);                                  // human drawer answers r0: replace the first
  assert.deepStrictEqual(S.policies.map((c) => c.id), ['toughOnCrime', 'welfare']);
  assert.strictEqual(S.mods.priceMult, 1, 'the replaced policy no longer applies');
  const S2 = withHuman([]);
  enact(S2, { id: 'landSale' }, 1); enact(S2, { id: 'toughOnCrime' }, 1);
  assert.throws(() => enact(S2, { id: 'welfare' }, 0), (e) => e.req && e.req.type === 'replace' && e.req.options.length === 2);
});

test('a new government draws three policies and keeps one; the other two stay in the deck', () => {
  let req = null;
  try { govDraw(withHuman([]), setupGame({}, ['poor'], 1).players[0]); } catch (e) { /* different seed: only checks it can run */ }
  const S1 = withHuman([]);
  try { govDraw(S1, S1.players[0]); } catch (e) { req = e.req; }
  assert.ok(req && req.type === 'policy' && req.options.length === 3);
  assert.strictEqual(new Set(req.options.map((o) => o.id)).size, 3);
  const S2 = withHuman([req.options[1].id]);
  govDraw(S2, S2.players[0]);
  const kept = req.options[1].id, back = [req.options[0].id, req.options[2].id];
  const inDeck = policyPool(S2).map((p) => p.id);
  if (!POL[kept].once) assert.deepStrictEqual(S2.policies.map((c) => c.id), [kept]);
  assert.ok(back.every((id) => inDeck.includes(id)), 'unchosen cards go back to the deck');
});

test('instant policies (levy, bailout) take no slot and stay in the deck', () => {
  const S = fresh();
  enact(S, { id: 'bailout' }, 0); enact(S, { id: 'wealthLevy' }, 0);
  assert.strictEqual(S.policies.length, 0);
  assert.ok(policyPool(S).some((p) => p.id === 'bailout'));
});

test('Karma still holds the movement and prison cards; policies never move anyone', () => {
  assert.ok(KARMA.some((c) => c.adv !== undefined || c.back || c.prison));
  const S = fresh(), p = S.players[0]; p.pos = 8;
  for (let k = 0; k < 40; k++) { land(S, p); assert.strictEqual(p.pos, 8); assert.strictEqual(p.prison, 0); }
});

test('the Go to Prison corner (tile 30) jails you in the Prison corner; landing on Prison itself is a visit', () => {
  const S = fresh(), p = S.players[0];
  p.pos = 10; land(S, p);
  assert.strictEqual(p.prison, 0, 'tile 10 is just visiting'); assert.strictEqual(p.pos, 10);
  p.pos = 30; land(S, p);
  assert.ok(p.prison > 0, 'tile 30 sends you to prison'); assert.strictEqual(p.pos, 10);
});
