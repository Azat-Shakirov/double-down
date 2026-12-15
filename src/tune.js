'use strict';
// Generalised tuner: round-number steps (cash 50, lap/seat 10), 2- or 3-class, optional class perks.
const fs = require('fs');
const { runBatch, summarize } = require('./sim');
const { makeRentTable } = require('./engine');
const BASE = { rentScale: 3, officeCostScale: 3, maxOffice: 1, officeMult: [1, 18], rentTable: makeRentTable(), rounds: 30,
  poorExemptTiles: false, purchaseTaxMult: 0, excludePolicies: ['taxHike'], levyAmt: 75 };
const MODES = { 2: { '2': 2, '3': 3, '4': 4 } };
const cfgFrom = (x, extra) => Object.assign({}, BASE, extra, {
  start: { poor: x.sp, rich: x.sr }, lap: { poor: x.lp, rich: x.lr }, seatBonus: x.seat });
function evaluate(x, extra, nc, N = 6000, seed = 5000) {
  let J = 0; const det = {};
  for (const [mode, n] of Object.entries(MODES[nc])) {
    const s = summarize(runBatch(cfgFrom(x, extra), mode, N, seed + n * 100), mode); det[mode] = s;
    for (const c of ['poor', 'rich']) if (s.winRate[c] != null) J += (s.winRate[c] - 100 / n) ** 2;
    J += 0.3 * (Math.max(...s.seatWin) - Math.min(...s.seatWin)) ** 2;
  }
  return { J, det };
}
function tune(x0, extra, nc, fixed = {}) {
  const base = { sp: 50, sr: 50, lp: 10, lr: 10, seat: 10 };
  const lim = { sp: [300, 1500], sr: [500, 2500], lp: [100, 500], lr: [50, 400], seat: [0, 150] };
  let x = { ...x0 }, best = evaluate(x, extra, nc);
  for (const scale of [2, 1, 1]) {
    for (let it = 0; it < 8; it++) {
      let improved = false;
      for (const k of Object.keys(x)) {
        if (k in fixed || !(k in base)) continue;
        for (const d of [+1, -1]) {
          const y = { ...x }; y[k] = Math.min(lim[k][1], Math.max(lim[k][0], y[k] + d * base[k] * scale));
          if (y[k] === x[k]) continue;
          if (nc === 2 && !(y.sp <= y.sr)) continue;
          if (y.lp < Math.max(y.lm || 0, y.lr)) continue;
          const e = evaluate(y, extra, nc);
          if (e.J < best.J - 0.05) { x = y; best = e; improved = true; }
        }
      }
      if (!improved) break;
    }
  }
  return { x, J: best.J };
}
module.exports = { BASE, cfgFrom, evaluate, tune };

const RECIPES = {
  poor_rich: { nc: 2, x0: { sp: 650, sr: 1250, lp: 300, lr: 170, seat: 70 }, extra: {} },
};
module.exports.RECIPES = RECIPES;
if (require.main === module) {
  const name = process.argv[2], r = RECIPES[name];
  const { x, J } = tune(r.x0, r.extra, r.nc, { lp: 300 });
  console.log(name, JSON.stringify(x), 'J=', J.toFixed(2));
  fs.writeFileSync(__dirname + '/../config/tuned_' + name + '.json', JSON.stringify({ x, extra: r.extra, nc: r.nc }, null, 1));
}
