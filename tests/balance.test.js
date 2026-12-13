'use strict';
// Balance regression tests. Run: npm test   (about 1 minute)
// Thresholds encode the design targets; if a rules change breaks one, re-tune (src/tune.js) or change the target on purpose.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { runBatch, summarize } = require('../src/sim');
const { cfgFrom } = require('../src/tune');
const { DEFAULT_CFG } = require('../src/engine');

const N = +process.env.N || 20000;
const load = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, '../config/tuned_' + n + '.json')));
const three = load('r1_three_class'), two = load('r2_poor_rich');
const C3 = cfgFrom(three.x, three.extra), C2 = cfgFrom(two.x, two.extra);
const run = (cfg, mode, seed = 111) => summarize(runBatch(cfg, mode, N, seed), mode);
const near = (v, target, tol, label) => assert.ok(Math.abs(v - target) <= tol, `${label}: ${v.toFixed(1)} not within ${tol} of ${target}`);

test('3-class: win rate per class within 3 pts of fair (3p) and 2.5 pts (4p)', () => {
  const s3 = run(C3, '3'), s4 = run(C3, '4');
  for (const c of ['poor', 'middle', 'rich']) { near(s3.winRate[c], 100 / 3, 3, '3p ' + c); near(s4.winRate[c], 25, 2.5, '4p ' + c); }
});
test('2-class (poor/rich): win rate within 3 pts of fair in 2p, 3p, 4p', () => {
  for (const [m, n] of [['2pr', 2], ['3b', 3], ['4b', 4]]) {
    const s = run(C2, m); for (const c of ['poor', 'rich']) near(s.winRate[c], 100 / n, 3, m + ' ' + c);
  }
});
test('seat order spread <= 3.5 pts', () => {
  for (const [cfg, m] of [[C3, '3'], [C3, '4'], [C2, '3b']]) {
    const s = run(cfg, m); assert.ok(Math.max(...s.seatWin) - Math.min(...s.seatWin) <= 3.5, m + ' seat spread ' + s.seatWin.join('/'));
  }
});
test('government holder edge (lift over fair share) <= 6.5 pts', () => {
  for (const [cfg, m] of [[C3, '3'], [C3, '4'], [C2, '3b']]) { const s = run(cfg, m); assert.ok(s.everGovWinRate - s.everGovBaseline <= 6.5, m + ' lift ' + (s.everGovWinRate - s.everGovBaseline).toFixed(1)); }
});
test('games are not degenerate: early-end rate 1-10%, <= 1 bankruptcy per 3p game', () => {
  const s = run(C3, '3'); const b = s.bankruptPerGame.poor + s.bankruptPerGame.middle + s.bankruptPerGame.rich;
  assert.ok(s.early >= 1 && s.early <= 10, 'early ' + s.early); assert.ok(b <= 1, 'bankruptcies ' + b);
});
test('cheating is break-even near a 30% challenge rate (no free money, not suicidal)', () => {
  const mk = (c) => ({ poor: { rate: 0, govRate: 0 }, middle: { rate: 0, govRate: 0 }, rich: { rate: 0, govRate: 0 }, [c]: { rate: 0.25, govRate: 0.25 } });
  const base = run(C3, '3', 222);
  const at = (vig) => summarize(runBatch({ ...C3, cheatByClass: mk('middle'), cheat: { ...DEFAULT_CFG.cheat, vigilance: vig } }, '3', N, 222), 'c');
  near(at(0.30).winRate.middle - base.winRate.middle, 0, 2.5, 'vigilance .30 delta');
  assert.ok(at(0.15).winRate.middle - base.winRate.middle > 1.5, 'cheating should pay at 15% vigilance');
  assert.ok(at(0.45).winRate.middle - base.winRate.middle < -2, 'cheating should lose at 45% vigilance');
});
test('every policy keeps government lift <= 12 pts when forced', () => {
  const { POLICY_IDS } = require('../src/engine');
  for (const id of POLICY_IDS.filter((p) => p !== 'taxHike')) {
    const s = summarize(runBatch({ ...C3, forcePolicy: id }, '3', Math.round(N / 2), 333), id);
    assert.ok(s.everGovWinRate - s.everGovBaseline <= 12, id + ' lift ' + (s.everGovWinRate - s.everGovBaseline).toFixed(1));
  }
});
