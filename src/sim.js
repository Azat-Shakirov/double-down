'use strict';
const { playGame, DEFAULT_CFG, POLICY_IDS, rng } = require('./engine');
const CLS = ['poor', 'middle', 'rich'];

function shuffle(a, R) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// mode: '3' = one of each class; '4' = one of each + 1 random; '4r' = 4 random classes
function lineup(mode, R) {
  if (mode === '3') return shuffle(['poor', 'middle', 'rich'], R);
  if (mode === '4') return shuffle(['poor', 'middle', 'rich', CLS[Math.floor(R() * 3)]], R);
  if (mode === '4r') return Array.from({ length: 4 }, () => CLS[Math.floor(R() * 3)]);
  if (mode === '2pr') return shuffle(['poor', 'rich'], R);
  if (mode === '3b') return shuffle(['poor', 'rich', ['poor', 'rich'][Math.floor(R() * 2)]], R);
  if (mode === '4b') return shuffle(['poor', 'rich', ['poor', 'rich'][Math.floor(R() * 2)], ['poor', 'rich'][Math.floor(R() * 2)]], R);
  throw new Error('bad mode');
}

function runBatch(cfg, mode, N, seedBase = 1000) {
  const R = rng(seedBase * 7 + 13);
  const A = { N, wins: { poor: 0, middle: 0, rich: 0 }, seen: { poor: 0, middle: 0, rich: 0 }, seatWins: [], early: 0, rounds: 0,
    govEndWins: 0, govEndN: 0, govRoundsShare: { poor: 0, middle: 0, rich: 0 }, govRoundsTot: 0, noGovRounds: 0, totalRounds: 0,
    nwShare10: { poor: 0, middle: 0, rich: 0 }, nwSum10: 0, tax: 0, terms: 0, strikes: 0, bankrupt: { poor: 0, middle: 0, rich: 0 },
    trades: 0, offices: 0, sets: 0, cheatTries: 0, caught: 0, govCheatTries: 0, govCaught: 0, cheatNet: { poor: 0, middle: 0, rich: 0 },
    govWinWhenEverGov: 0, everGovN: 0, everGovExpected: 0, finalWorthShare: { poor: 0, middle: 0, rich: 0 }, avgGovTermRounds: 0, govTermsEnded: 0,
    lapPaid: { poor: 0, middle: 0, rich: 0 }, leviesPaid: 0, passUsed: 0, passDrawn: 0, passNet: { poor: 0, middle: 0, rich: 0 }, fp: { poor: {}, middle: {}, rich: {} }, bribes: 0 };
  for (let g = 0; g < N; g++) {
    const classes = lineup(mode, R);
    const r = playGame(cfg, classes, seedBase + g);
    A.wins[r.winnerCls]++; classes.forEach((c) => A.seen[c]++);
    A.seatWins[r.seatWinner] = (A.seatWins[r.seatWinner] || 0) + 1;
    if (r.earlyEnd) A.early++;
    A.rounds += r.rounds; A.totalRounds += r.rounds;
    if (r.govEnd >= 0) { A.govEndN++; if (r.govEnd === r.winner) A.govEndWins++; }
    // held-gov-at-any-time effect
    const ever = r.govRounds.map((x) => x > 0);
    const everCount = ever.filter(Boolean).length;
    if (everCount > 0) { A.everGovN += everCount; ever.forEach((e, i) => { if (e && i === r.winner) A.govWinWhenEverGov++; }); A.everGovExpected += everCount / classes.length; }
    r.govRounds.forEach((x, i) => { A.govRoundsShare[classes[i]] += x; A.govRoundsTot += x; });
    A.noGovRounds += r.rounds - r.govRounds.reduce((a, b) => a + b, 0);
    if (r.nw[10]) { const tot = r.nw[10].reduce((a, b) => a + b, 0); r.nw[10].forEach((x, i) => { A.nwShare10[classes[i]] += x; }); A.nwSum10 += tot; }
    const tw = r.worth.reduce((a, b) => a + Math.max(b, 0), 0);
    r.worth.forEach((x, i) => { A.finalWorthShare[classes[i]] += Math.max(x, 0) / tw; });
    const s = r.stats;
    A.tax += s.taxIncome; A.terms += s.govTerms; A.strikes += s.strikes; A.trades += s.trades; A.offices += s.offices; A.sets += r.sets;
    s.bankrupt.forEach((c) => A.bankrupt[c]++);
    A.cheatTries += s.cheatTries; A.caught += s.caught; A.govCheatTries += s.govCheatTries; A.govCaught += s.govCaught;
    CLS.forEach((c) => { A.cheatNet[c] += s.cheatNet[c]; A.lapPaid[c] += s.lapPaid[c]; });
    r.ps.forEach((q, i) => { const o = A.fp[classes[i]]; for (const k in q) o[k] = (o[k] || 0) + q[k]; });
    A.bribes += s.bribes;
    A.leviesPaid += s.leviesPaid; A.passUsed += s.passUsed; A.passDrawn += s.passDrawn; CLS.forEach((c) => { A.passNet[c] += s.passNet[c]; });
  }
  return A;
}

const pct = (x, n) => (100 * x / n);
function wilson(k, n) { const z = 1.96, p = k / n; const d = 1 + z * z / n; const c = p + z * z / (2 * n); const m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [100 * (c - m) / d, 100 * (c + m) / d]; }

function summarize(A, label) {
  const n = A.N;
  const wr = {}; CLS.forEach((c) => { wr[c] = A.seen[c] ? pct(A.wins[c], A.seen[c]) : null; });
  return {
    label, N: n,
    winRate: wr,                                   // wins per appearance, %
    winRateRaw: Object.fromEntries(CLS.map((c) => [c, pct(A.wins[c], n)])),
    seatWin: A.seatWins.map((x) => +(pct(x, n)).toFixed(1)),
    early: +pct(A.early, n).toFixed(1),
    avgRounds: +(A.rounds / n).toFixed(1),
    govWinGivenGovAtEnd: A.govEndN ? +pct(A.govEndWins, A.govEndN).toFixed(1) : null,
    govAtEndShare: +pct(A.govEndN, n).toFixed(1),
    govRoundShare: Object.fromEntries(CLS.map((c) => [c, +pct(A.govRoundsShare[c], A.totalRounds).toFixed(1)])),
    noGovPct: +pct(A.noGovRounds, A.totalRounds).toFixed(1),
    everGovWinRate: A.everGovN ? +pct(A.govWinWhenEverGov, A.everGovN).toFixed(1) : null,
    everGovBaseline: A.everGovN ? +pct(A.everGovExpected, A.everGovN).toFixed(1) : null,
    worthShare: Object.fromEntries(CLS.map((c) => [c, +(100 * A.finalWorthShare[c] / n).toFixed(1)])),
    nwShare10: Object.fromEntries(CLS.map((c) => [c, +(100 * A.nwShare10[c] / A.nwSum10).toFixed(1)])),
    taxPerGame: +(A.tax / n).toFixed(0), termsPerGame: +(A.terms / n).toFixed(2), strikesPerGame: +(A.strikes / n).toFixed(2),
    bankruptPerGame: Object.fromEntries(CLS.map((c) => [c, +(A.bankrupt[c] / n).toFixed(3)])),
    tradesPerGame: +(A.trades / n).toFixed(2), officesPerGame: +(A.offices / n).toFixed(1), setsAtEnd: +(A.sets / n).toFixed(2),
    cheatTries: +(A.cheatTries / n).toFixed(2), caughtRate: A.cheatTries ? +pct(A.caught, A.cheatTries).toFixed(1) : null,
    passDrawn: +(A.passDrawn / n).toFixed(2), passUsed: +(A.passUsed / n).toFixed(2), passNetPerGame: Object.fromEntries(CLS.map((c) => [c, +(A.passNet[c] / n).toFixed(1)])),
    fingerprint: Object.fromEntries(CLS.map((c) => [c, Object.fromEntries(Object.entries(A.fp[c]).map(([k, v]) => [k, A.seen[c] ? +(v / A.seen[c]).toFixed(1) : 0]))])), bribesPerGame: +(A.bribes / n).toFixed(2),
    govCheatTries: +(A.govCheatTries / n).toFixed(2), cheatNetPerGame: Object.fromEntries(CLS.map((c) => [c, +(A.cheatNet[c] / n).toFixed(1)])),
  };
}

module.exports = { runBatch, summarize, wilson, lineup, CLS, pct };

if (require.main === module) {
  const N = +process.argv[2] || 20000;
  for (const mode of ['3', '4']) {
    const A = runBatch({}, mode, N);
    const s = summarize(A, 'baseline mode ' + mode);
    console.log(JSON.stringify(s, null, 1));
  }
}
