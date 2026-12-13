'use strict';
// Rule fixes reported from play-testing: bankruptcy transfers, policy deck contents, prison and police corners.
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/engine');
const { setupGame, pay, land, POLICYCARDS, KARMA } = E._t;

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

test('policy deck holds only laws: money cards with a name, no movement and no prison', () => {
  for (const c of POLICYCARDS) {
    assert.ok(c.n, 'named law');
    assert.ok(c.m !== undefined || c.toGov !== undefined, 'money effect only');
    assert.ok(c.adv === undefined && c.back === undefined && !c.prison && c.each === undefined);
  }
  assert.ok(KARMA.some((c) => c.adv !== undefined || c.back || c.prison), 'movement stays in the Karma deck');
});

test('landing on Prison or the Police corner never jails you', () => {
  for (const tile of [10, 30]) {
    const S = fresh(), p = S.players[0];
    p.pos = tile; land(S, p);
    assert.strictEqual(p.prison, 0, 'tile ' + tile); assert.strictEqual(p.pos, tile);
  }
});
