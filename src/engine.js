'use strict';
// Double Down - rules engine (pure, deterministic given seed). Shared by sims and the future web demo.

function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- board (read from the image, clockwise from Start)
const GROUPS = ['green', 'teal', 'purple', 'brown', 'orange', 'magenta', 'red', 'yellow'];
const OFFICE_COST = [50, 50, 100, 100, 150, 150, 200, 200];
// Each colour set is one brand (logo colour = tile colour) in one US region; every state appears once.
const BRANDS = ['Starbucks', 'Walmart', 'FedEx', 'UPS', 'Home Depot', 'T-Mobile', 'Coca-Cola', "McDonald's"];
const P = (state, g, price) => ({ t: 'prop', name: BRANDS[g] + ' ' + state, brand: BRANDS[g], state, g, price });
const F = (name) => ({ t: 'fact', name, price: 200 });
const TILES = [
  { t: 'start', name: 'Double Down' },
  P('Oregon', 0, 60), { t: 'karma' }, P('Washington', 0, 60), { t: 'taxpct', pct: 0.10 }, F('Coal'),
  P('Arkansas', 1, 100), P('Oklahoma', 1, 110), { t: 'policy' }, P('Texas', 1, 120),
  { t: 'prison' },
  P('Indiana', 2, 130), { t: 'cheat' }, P('Michigan', 2, 140), P('Ohio', 2, 160), F('Copper'),
  P('Alabama', 3, 180), { t: 'karma' }, P('North Carolina', 3, 190), P('Georgia', 3, 200),
  { t: 'judge' },
  P('Maryland', 4, 210), { t: 'policy' }, P('Virginia', 4, 220), P('Pennsylvania', 4, 240), F('Cement'),
  P('Nevada', 5, 260), { t: 'karma' }, P('Utah', 5, 270), P('Colorado', 5, 280),
  { t: 'gotoprison' },
  P('Connecticut', 6, 290), P('New Jersey', 6, 300), { t: 'karma' }, P('Massachusetts', 6, 320), F('Steel'), { t: 'cheat' },
  P('New York', 7, 360), { t: 'taxflat', amt: 75 }, P('California', 7, 400),
];
const GROUP_TILES = GROUPS.map((_, g) => TILES.map((t, i) => (t.t === 'prop' && t.g === g ? i : -1)).filter((i) => i >= 0));
const FACT_TILES = TILES.map((t, i) => (t.t === 'fact' ? i : -1)).filter((i) => i >= 0);
const TILE_JUDGE = 20, TILE_PRISON = 10;

// ---------------------------------------------------------------- default config (everything tunable lives here)
const DEFAULT_CFG = {
  rounds: 30,
  start: { poor: 700, middle: 1200, rich: 1250 },
  lap: { poor: 300, middle: 180, rich: 170 },
  tax: { poor: 0, middle: 10, rich: 20 },               // per taxed transaction, paid to government
  strikeLimit: { poor: 2, middle: 3, rich: 2 },
  rentScale: 3, officeMult: [1, 18], officeCostScale: 3, factRent: [25, 50, 100, 200], maxOffice: 1,
  prisonFine: 50,
  cheat: { inflate: 0.5, vigilance: 0.35, falseAlarm: 0.03, falseFine: 100, passMinAmt: 60, fineMult: 2, govFineMult: 4 },
  cheatByClass: null,            // e.g. {poor:{rate:.2,govRate:.2},...}; default everyone honest
  buyReserve: 60, officeReserve: 150,
  tradeMult: 2.0,                // bots buy out the last tile of a set at this x price; null disables trading
  forcePolicy: null,             // null = gov picks best of 2 drawn; 'none' = no policies; or a policy id
  govEnabled: true,
  rentTable: null,              // {tileIndex:{base,office}} explicit rounded rents (see makeRentTable)
  classPerks: {},               // e.g. {rich:{officeCost:0.7,bribe:100,fineMult:0.5}, middle:{buyout:1.5,priceMult:.9}}
  excludePolicies: ['taxHike'],          // policy ids removed from the deck
  levyAmt: 75,                 // Wealth Levy one-shot amount
  poorExemptTiles: false,        // poor also skips the two Income Tax tiles
  judgeClaims: false,           // vacant seat can also be claimed by landing on Judge
  passClaims: false,            // vacant seat can be claimed by passing Start
  purchaseTaxMult: 0,           // tax on bank purchases/office builds as a fraction of the normal rate (1 = user's choice, 0 = rent only)
  seatBonus: 60,                 // extra starting cash per seat index (0 = first player)
  startGov: false,              // seat is filled at game start by a random player
};

// ---------------------------------------------------------------- mods set by policies
const newMods = () => ({
  rentG: new Array(8).fill(1), factRent: 1, taxMult: 1, priceMult: 1, officeCostMult: 1, incomeTaxMult: 1,
  prisonMult: 1, catchMult: 1, fineMult: 1, lapAdd: { poor: 0, middle: 0, rich: 0 }, lapMult: 1,
});

// ---------------------------------------------------------------- helpers
const perk = (S, p, k, d) => { const e = S.cfg.classPerks[p.cls]; return e && e[k] !== undefined ? e[k] : d; };
const alive = (S) => S.players.filter((p) => !p.bankrupt);
const hasSet = (S, pid, g) => GROUP_TILES[g].every((i) => S.owner[i] === pid);
const factCount = (S, pid) => FACT_TILES.filter((i) => S.owner[i] === pid).length;
const baseRent = (price, c) => Math.max(2, Math.round((price / 10) * (0.5 + price / 800) * c.rentScale));
const sample = (S, arr) => arr[Math.floor(S.R() * arr.length)];

function rentOf(S, i) {
  const t = TILES[i], c = S.cfg, o = S.owner[i];
  if (t.t === 'fact') return Math.max(1, Math.round(c.factRent[factCount(S, o) - 1] * c.rentScale * S.mods.factRent));
  let r = c.rentTable ? (S.level[i] > 0 ? c.rentTable[i].office : c.rentTable[i].base) : baseRent(t.price, c) * c.officeMult[S.level[i]];
  if (S.level[i] === 0 && hasSet(S, o, t.g)) r *= 2;
  return Math.max(1, Math.round(r * S.mods.rentG[t.g]));
}

function netWorth(S, p) {
  let w = p.cash;
  for (let i = 0; i < 40; i++) if (S.owner[i] === p.id) {
    w += TILES[i].price;
    if (TILES[i].t === 'prop') w += S.level[i] * Math.round(OFFICE_COST[TILES[i].g] * S.cfg.officeCostScale);
  }
  return w;
}

// ---------------------------------------------------------------- money
function liquidate(S, p, need) {
  while (p.cash < need) {
    let best = -1;
    for (let i = 0; i < 40; i++) if (S.owner[i] === p.id && S.level[i] > 0 && (best < 0 || S.level[i] > S.level[best])) best = i;
    if (best >= 0) { S.level[best]--; p.cash += Math.round(OFFICE_COST[TILES[best].g] * S.cfg.officeCostScale) / 2; continue; }
    let sell = -1;
    for (let i = 0; i < 40; i++) if (S.owner[i] === p.id) {
      const inSet = TILES[i].t === 'prop' && hasSet(S, p.id, TILES[i].g);
      const key = TILES[i].price + (inSet ? 1000 : 0);
      if (sell < 0 || key < sell.key) sell = { i, key };
    }
    if (sell < 0) break;
    S.owner[sell.i] = -1; S.level[sell.i] = 0; p.cash += TILES[sell.i].price / 2;
  }
}

function pay(S, p, amt, to) {            // to = player or null (bank). returns true if fully paid
  if (amt <= 0) return true;
  if (p.cash < amt) liquidate(S, p, amt);
  if (p.cash >= amt) { p.cash -= amt; if (to) to.cash += amt; return true; }
  goBankrupt(S, p, to);
  return false;
}

function goBankrupt(S, p, to) {
  p.bankrupt = true;
  if (to) to.cash += p.cash;
  p.cash = 0;
  for (let i = 0; i < 40; i++) if (S.owner[i] === p.id) { S.owner[i] = to ? to.id : -1; S.level[i] = 0; }
  S.stats.bankrupt.push(p.cls);
  if (S.gov === p.id) removeGov(S);
  if (alive(S).length <= 1) S.over = true;
}

// ---------------------------------------------------------------- policies
function groupVals(S, gid, gi) {
  let g = 0, o = 0;
  GROUP_TILES[gi].forEach((i) => { const ow = S.owner[i]; if (ow === gid) g += TILES[i].price; else if (ow >= 0) o += TILES[i].price; });
  return [g, o];
}
function bestGroup(S, gid, fn) {
  if (gid < 0) return Math.floor(S.R() * 8);
  let best = 0, bs = -1e9;
  for (let gi = 0; gi < 8; gi++) { const [g, o] = groupVals(S, gid, gi); const s = fn(g, o); if (s > bs) { bs = s; best = gi; } }
  return best;
}
const others = (S, gid) => alive(S).filter((q) => q.id !== gid);

const POLICIES = [
  { id: 'rentControl', make(S, gid) { const gi = bestGroup(S, gid, (g, o) => o - 2 * g); const [g, o] = groupVals(S, gid, gi); return { score: 0.02 * o - 0.04 * g, apply: () => { S.mods.rentG[gi] = 0.5; } }; } },
  { id: 'rentBoom', make(S, gid) { const gi = bestGroup(S, gid, (g, o) => g - o); const [g, o] = groupVals(S, gid, gi); return { score: 0.03 * g - 0.02 * o, apply: () => { S.mods.rentG[gi] = 1.5; } }; } },
  { id: 'taxHike', make(S, gid) { const sc = others(S, gid).reduce((a, q) => a + S.cfg.tax[q.cls], 0); return { score: sc * 0.8, apply: () => { S.mods.taxMult = 2; } }; } },
  { id: 'taxHoliday', make(S) { return { score: -50, apply: () => { S.mods.taxMult = 0; } }; } },
  { id: 'factLevy', make(S, gid) { const mine = factCount(S, gid); return { score: mine >= 2 ? 12 : -4, apply: () => { S.mods.factRent = mine >= 2 ? 1.5 : 0.5; } }; } },
  { id: 'landSale', make(S) { return { score: 6, apply: () => { S.mods.priceMult = 0.8; } }; } },
  { id: 'buildStimulus', make(S) { return { score: -10, apply: () => { S.mods.officeCostMult = 0.5; } }; } },
  { id: 'austerity', make(S, gid) { return { score: 3 * others(S, gid).filter((q) => q.cls !== 'poor').length, apply: () => { S.mods.incomeTaxMult = 2; } }; } },
  { id: 'toughOnCrime', make(S) { return { score: 4, apply: () => { S.mods.prisonMult = 2; } }; } },
  { id: 'welfare', make(S, gid) { const poor = gid >= 0 && S.players[gid].cls === 'poor'; return { score: poor ? 30 : -10, apply: () => { S.mods.lapAdd.poor += 100; } }; } },
  { id: 'audit', make(S, gid) { const cheater = gid >= 0 && S.players[gid].govCheatRate > 0; return { score: cheater ? -20 : 5, apply: () => { S.mods.catchMult = 2; } }; } },
  { id: 'amnesty', make(S, gid) { const cheater = gid >= 0 && S.players[gid].govCheatRate > 0; return { score: cheater ? 15 : -5, apply: () => { S.mods.fineMult = 0.5; } }; } },
  { id: 'wealthLevy', make(S, gid) { return { score: 120, apply: () => {
      const r = others(S, gid).sort((a, b) => b.cash - a.cash)[0];
      if (r && gid >= 0 && r.cash > 300) { const amt = S.cfg.levyAmt; r.cash -= amt; S.players[gid].cash += amt; S.stats.leviesPaid++; }
    } }; } },
  { id: 'bailout', make(S, gid) { const poorest = alive(S).sort((a, b) => a.cash - b.cash)[0]; return { score: poorest && poorest.id === gid ? 100 : -20, apply: () => { const p = alive(S).sort((a, b) => a.cash - b.cash)[0]; if (p) p.cash += 150; } }; } },
  { id: 'lapStimulus', make(S) { return { score: -5, apply: () => { S.mods.lapMult = 1.5; } }; } },
];
const POLICY_IDS = POLICIES.map((p) => p.id);

function installPolicy(S, gid, caretaker) {
  const c = S.cfg;
  const POOL = POLICIES.filter((p) => !c.excludePolicies.includes(p.id));
  if (c.forcePolicy === 'none') return;
  let chosen;
  if (c.forcePolicy && c.forcePolicy !== 'random') chosen = POLICIES.find((p) => p.id === c.forcePolicy).make(S, gid);
  else if (caretaker || c.forcePolicy === 'random') chosen = sample(S, POOL).make(S, gid);
  else {
    const a = sample(S, POOL); let b = sample(S, POOL); while (b === a) b = sample(S, POOL);
    const ca = a.make(S, gid), cb = b.make(S, gid);
    chosen = ca.score >= cb.score ? ca : cb;
  }
  chosen.apply();
}

// ---------------------------------------------------------------- government
function becomeGov(S, p) {
  if (!S.cfg.govEnabled) return;
  S.gov = p.id; S.strikes = 0; S.mods = newMods(); S.stats.govTerms++; p.govSince = S.round;
  installPolicy(S, p.id, false);
}
function removeGov(S) {
  if (S.gov < 0) return;
  S.stats.govEnds++;
  S.gov = -1; S.strikes = 0; S.mods = newMods();
  installPolicy(S, -1, true);               // caretaker event: random policy applies until next government
}
function giveStrike(S) {
  if (S.gov < 0) return;
  S.strikes++; S.stats.strikes++;
  if (S.strikes >= S.cfg.strikeLimit[S.players[S.gov].cls]) removeGov(S);
}

// ---------------------------------------------------------------- cheating-aware settlement
function cheatRates(S, p) {
  const m = S.cfg.cheatByClass; if (!m) return [0, 0];
  const e = m[p.cls] || { rate: 0, govRate: 0 }; return [e.rate, e.govRate];
}
// payer owes `amt` to `owner` (a player). One party may cheat (owner inflates / payer deflates). Other party may challenge.
const takePass = (p, type) => { const k = p.passes.indexOf(type); if (k < 0) return false; p.passes.splice(k, 1); return true; };
function settle(S, payer, owner, amt, kind) {
  const c = S.cfg.cheat, st = S.stats;
  payer.ps.rentOut += amt; owner.ps.rentIn += amt;
  const delta = Math.max(1, Math.round(amt * c.inflate));
  // Cheat Pass cards: one unpunished cheat action (bots wait for a rent worth cheating on)
  if (amt >= c.passMinAmt && owner.passes.includes('overcharge') && takePass(owner, 'overcharge')) {
    st.passUsed++; st.passNet[owner.cls] += delta; pay(S, payer, amt + delta, owner); return;
  }
  if (amt >= c.passMinAmt && payer.passes.includes('underpay') && takePass(payer, 'underpay')) {
    st.passUsed++; st.passNet[payer.cls] += delta; pay(S, payer, Math.max(0, amt - delta), owner); return;
  }
  let cheater = null, claim = amt;
  const [or, og] = cheatRates(S, owner), [pr, pg] = cheatRates(S, payer);
  const ownerRate = S.gov === owner.id ? og : or, payerRate = S.gov === payer.id ? pg : pr;
  if (ownerRate > 0 && S.R() < ownerRate) { cheater = owner; claim = amt + delta; }
  else if (payerRate > 0 && S.R() < payerRate) { cheater = payer; claim = Math.max(0, amt - delta); }
  const victim = cheater ? (cheater === owner ? payer : owner) : null;
  const chProb = cheater ? Math.min(1, c.vigilance * S.mods.catchMult) : c.falseAlarm;
  const challenged = S.R() < chProb;
  const isGov = cheater && cheater.id === S.gov;
  if (cheater) { st.cheatTries++; if (isGov) st.govCheatTries++; }
  if (challenged && cheater) {
    st.caught++; if (isGov) st.govCaught++;
    // true amount settles, cheater pays fine to victim
    if (!pay(S, payer, amt, owner)) return;
    const fine = Math.round(delta * (isGov ? c.govFineMult : c.fineMult) * S.mods.fineMult * perk(S, cheater, 'fineMult', 1));
    const cr = cheater;
    pay(S, cr, fine, victim);
    st.cheatNet[cr.cls] -= (fine);     // fines are net loss (the cheat gain was refunded)
    if (isGov && S.gov === cr.id) giveStrike(S);
    return;
  }
  if (challenged && !cheater) {            // false accusation: challenger pays the accused
    const accuser = S.R() < 0.5 ? payer : owner;   // either side may mis-challenge
    const accused = accuser === payer ? owner : payer;
    if (!pay(S, payer, amt, owner)) return;
    pay(S, accuser, c.falseFine, accused);
    return;
  }
  // unchallenged: money moves at the claimed amount
  if (cheater) { st.cheatNet[cheater.cls] += delta; }
  pay(S, payer, claim, owner);
}

function collectTax(S, payer, mult = 1) {
  if (S.gov < 0 || payer.id === S.gov || payer.bankrupt) return;
  const base = Math.round(S.cfg.tax[payer.cls] * S.mods.taxMult * mult);
  if (base <= 0) return;
  if (payer.passes.includes('taxDodge') && takePass(payer, 'taxDodge')) { S.stats.passUsed++; S.stats.passNet[payer.cls] += base; return; }
  const gp = S.players[S.gov];
  if (gp.passes.includes('taxSkim') && takePass(gp, 'taxSkim')) { S.stats.passUsed++; S.stats.passNet[gp.cls] += base; S.stats.taxIncome += 2 * base; pay(S, payer, 2 * base, gp); return; }
  S.stats.taxIncome += base; payer.ps.taxPaid += base; gp.ps.taxIn += base;
  settleTax(S, payer, S.players[S.gov], base);
}
function settleTax(S, payer, gov, amt) {
  const c = S.cfg.cheat, st = S.stats;
  const [, og] = cheatRates(S, gov);
  if (og > 0 && S.R() < og) {
    const delta = amt;                       // an over-taxing government doubles the tax claim
    st.cheatTries++; st.govCheatTries++;
    if (S.R() < Math.min(1, c.vigilance * S.mods.catchMult)) {
      st.caught++; st.govCaught++;
      pay(S, payer, amt, gov);
      const fine = Math.round(delta * c.govFineMult * S.mods.fineMult);
      pay(S, gov, fine, payer); st.cheatNet[gov.cls] -= fine;
      giveStrike(S);
      return;
    }
    st.cheatNet[gov.cls] += delta;
    pay(S, payer, amt + delta, gov); return;
  }
  pay(S, payer, amt, gov);
}

// ---------------------------------------------------------------- cards (EV~0 placeholders until real card text exists)
const KARMA = [{ m: 100 }, { m: 50 }, { m: 150 }, { m: -100 }, { m: -50 }, { m: -150 }, { adv: 0 }, { prison: 1 }, { each: 20 }, { each: -20 }, { back: 3 }, { m: 60 }];
const POLICYCARDS = [{ m: 60 }, { m: -60 }, { toGov: 40 }, { m: 40 }, { adv: TILE_JUDGE }, { m: -30 }, { m: 80 }, { toGov: 60 }, { m: -80 }, { m: 30 }];
const CHEATCARDS = [{ pass: 'overcharge' }, { pass: 'overcharge' }, { pass: 'underpay' }, { pass: 'underpay' }, { pass: 'taxDodge' }, { pass: 'taxSkim' }];

function drawCard(S, p, deck) {
  const card = sample(S, deck);
  if (card.pass) { if (p.passes.length < 2) p.passes.push(card.pass); S.stats.passDrawn++; return; }
  if (card.m) { if (card.m > 0) p.cash += card.m; else pay(S, p, -card.m, null); }
  else if (card.toGov !== undefined) pay(S, p, card.toGov, S.gov >= 0 && S.gov !== p.id ? S.players[S.gov] : null);
  else if (card.each !== undefined) { for (const q of alive(S)) if (q !== p) { if (card.each > 0) pay(S, q, card.each, p); else pay(S, p, -card.each, q); if (S.over || p.bankrupt) return; } }
  else if (card.adv !== undefined) { moveTo(S, p, card.adv); }
  else if (card.prison) goToPrison(S, p);
  else if (card.back) { p.pos = (p.pos + 40 - card.back) % 40; land(S, p); }
  else if (card.gamble) { const [g, r, l] = card.gamble; if (g * (1 - r) - l * r >= -5) { if (S.R() < r) pay(S, p, l, null); else p.cash += g; } }
}

// ---------------------------------------------------------------- movement / landing
function lapBonus(S, p) { return Math.round((S.cfg.lap[p.cls] + S.mods.lapAdd[p.cls]) * S.mods.lapMult); }
function moveTo(S, p, target) { const steps = (target - p.pos + 40) % 40; move(S, p, steps === 0 ? 40 : steps); }
function move(S, p, steps) {
  const np = (p.pos + steps) % 40;
  const lapped = np < p.pos || steps >= 40;
  if (lapped) { p.cash += lapBonus(S, p); S.stats.lapPaid[p.cls] += lapBonus(S, p); }
  p.pos = np;
  if (lapped && np !== 0 && S.cfg.passClaims && S.gov < 0) becomeGov(S, p);
  land(S, p);
}
function goToPrison(S, p) { p.pos = TILE_PRISON; p.prison = 3; p.doubles = 0; }

function buyDecision(S, p, price) {
  price = Math.round(price * perk(S, p, 'priceMult', 1));
  const taxTo = (S.gov >= 0 && S.gov !== p.id) ? S.cfg.tax[p.cls] * S.mods.taxMult * S.cfg.purchaseTaxMult : 0;
  return p.cash - price - taxTo >= S.cfg.buyReserve;
}
function buy(S, p, i) {
  const price = Math.round(TILES[i].price * S.mods.priceMult * perk(S, p, 'priceMult', 1));
  pay(S, p, price, null); if (p.bankrupt) return;
  S.owner[i] = p.id; S.level[i] = 0; p.ps.bought++;
  collectTax(S, p, S.cfg.purchaseTaxMult);
}

function land(S, p) {
  if (S.over || p.bankrupt) return;
  const t = TILES[p.pos], c = S.cfg;
  switch (t.t) {
    case 'start':
      if (S.gov < 0) becomeGov(S, p); else if (S.gov !== p.id) giveStrike(S);
      break;
    case 'judge':
      if (S.gov < 0 && c.judgeClaims) becomeGov(S, p);
      else if (S.gov >= 0 && S.gov !== p.id) giveStrike(S);
      break;
    case 'prop': case 'fact': {
      const o = S.owner[p.pos];
      if (o < 0) { const price = Math.round(t.price * S.mods.priceMult); if (buyDecision(S, p, price)) buy(S, p, p.pos); }
      else if (o !== p.id && !S.players[o].bankrupt) {
        const owner = S.players[o];
        settle(S, p, owner, rentOf(S, p.pos), 'rent');
        if (!p.bankrupt) collectTax(S, p);
      }
      break;
    }
    case 'taxpct': if (!(c.poorExemptTiles && p.cls === 'poor')) pay(S, p, Math.round(p.cash * t.pct * S.mods.incomeTaxMult), null); break;
    case 'taxflat': if (!(c.poorExemptTiles && p.cls === 'poor')) pay(S, p, Math.round(t.amt * S.mods.incomeTaxMult), null); break;
    case 'karma': drawCard(S, p, KARMA); break;
    case 'policy': drawCard(S, p, POLICYCARDS); break;
    case 'cheat': drawCard(S, p, CHEATCARDS); break;
    case 'gotoprison': goToPrison(S, p); break;
  }
}

// ---------------------------------------------------------------- turn logic (bot)
function tryBuyout(S, p) {
  const c = S.cfg; if (c.tradeMult == null) return;
  const tm = perk(S, p, 'buyout', c.tradeMult);
  for (let g = 0; g < 8; g++) {
    const tiles = GROUP_TILES[g];
    const mine = tiles.filter((i) => S.owner[i] === p.id);
    if (mine.length !== tiles.length - 1) continue;
    const gap = tiles.find((i) => S.owner[i] !== p.id);
    const q = S.owner[gap]; if (q < 0 || S.players[q].bankrupt || S.level[gap] > 0) continue;
    const offer = Math.round(TILES[gap].price * tm);
    if (p.cash - offer < c.buyReserve) continue;
    p.cash -= offer; S.players[q].cash += offer; S.owner[gap] = p.id; S.stats.trades++; p.ps.trades++; return;
  }
}
function tryBuild(S, p) {
  if (S.gov === p.id) return;                   // government cannot build offices
  const c = S.cfg;
  for (let guard = 0; guard < 6; guard++) {
    let built = false;
    for (let g = 0; g < 8; g++) {
      if (!hasSet(S, p.id, g)) continue;
      const tiles = GROUP_TILES[g];
      const minL = Math.min(...tiles.map((i) => S.level[i]));
      if (minL >= c.maxOffice) continue;
      const i = tiles.find((x) => S.level[x] === minL);
      const cost = Math.round(OFFICE_COST[g] * c.officeCostScale * S.mods.officeCostMult * perk(S, p, 'officeCost', 1));
      const taxTo = (S.gov >= 0) ? c.tax[p.cls] * S.mods.taxMult * c.purchaseTaxMult : 0;
      if (p.cash - cost - taxTo < c.officeReserve) continue;
      pay(S, p, cost, null); S.level[i]++; collectTax(S, p, c.purchaseTaxMult); built = true; S.stats.offices++; p.ps.offices++;
      if (p.bankrupt) return;
    }
    if (!built) break;
  }
}
const roll = (S) => { const a = 1 + Math.floor(S.R() * 6), b = 1 + Math.floor(S.R() * 6); return [a + b, a === b]; };

function tryBribe(S, p) {                       // class perk: pay the bank to wipe a strike off your own government
  const cost = perk(S, p, 'bribe', 0);
  if (!cost || S.gov !== p.id || S.strikes < 1) return;
  if (S.strikes >= S.cfg.strikeLimit[p.cls] - 1 && p.cash > cost + 300) { p.cash -= cost; S.strikes--; S.stats.bribes++; p.ps.bribes++; }
}
function turn(S, p) {
  tryBribe(S, p); tryBuyout(S, p); tryBuild(S, p);
  let doublesInRow = 0;
  for (;;) {
    if (S.over || p.bankrupt) return;
    const [total, dbl] = roll(S);
    if (p.prison > 0) {
      const fine = Math.round(S.cfg.prisonFine * S.mods.prisonMult);
      if (dbl) { p.prison = 0; move(S, p, total); return; }
      p.prison--;
      if (p.prison === 0 || p.cash > 300) { p.prison = 0; pay(S, p, fine, null); if (!p.bankrupt) move(S, p, total); }
      return;
    }
    if (dbl) { doublesInRow++; if (doublesInRow === 3) { goToPrison(S, p); return; } }
    move(S, p, total);
    if (S.over || p.bankrupt || p.prison > 0 || !dbl) return;
  }
}

// ---------------------------------------------------------------- game
function newStats() {
  return { bankrupt: [], strikes: 0, govTerms: 0, govEnds: 0, taxIncome: 0, trades: 0, offices: 0, leviesPaid: 0,
    bribes: 0, passDrawn: 0, passUsed: 0, passNet: { poor: 0, middle: 0, rich: 0 }, cheatTries: 0, caught: 0, govCheatTries: 0, govCaught: 0, cheatNet: { poor: 0, middle: 0, rich: 0 }, lapPaid: { poor: 0, middle: 0, rich: 0 } };
}
function playGame(cfgIn, classes, seed) {
  const cfg = Object.assign({}, DEFAULT_CFG, cfgIn);
  if (!cfg.rentTable) cfg.rentTable = makeRentTable(cfg.rentScale, cfg.officeMult[1]);
  const S = { cfg, R: rng(seed), round: 0, owner: new Array(40).fill(-1), level: new Array(40).fill(0), gov: -1, strikes: 0,
    mods: newMods(), players: [], stats: newStats(), over: false };
  classes.forEach((cls, i) => S.players.push({ id: i, cls, cash: cfg.start[cls] + cfg.seatBonus * i, pos: 0, prison: 0, bankrupt: false, passes: [], ps: { bought: 0, offices: 0, trades: 0, bribes: 0, rentIn: 0, rentOut: 0, taxPaid: 0, taxIn: 0 }, govRounds: 0, govCheatRate: cheatRates(S, { cls })[1] }));
  if (cfg.startGov) becomeGov(S, S.players[Math.floor(S.R() * S.players.length)]);
  const nw = { 10: null, 20: null };
  let rounds = 0, govAt = [];
  for (S.round = 1; S.round <= cfg.rounds && !S.over; S.round++) {
    for (const p of S.players) { if (p.bankrupt || S.over) continue; turn(S, p); }
    if (S.gov >= 0) S.players[S.gov].govRounds++;
    rounds = S.round;
    if (S.round === 10 || S.round === 20) nw[S.round] = S.players.map((q) => (q.bankrupt ? 0 : netWorth(S, q)));
  }
  const live = alive(S);
  const worth = S.players.map((q) => (q.bankrupt ? -1 : netWorth(S, q)));
  let w = 0; worth.forEach((x, i) => { if (x > worth[w]) w = i; });
  const sets = GROUP_TILES.filter((ts) => S.owner[ts[0]] >= 0 && ts.every((i) => S.owner[i] === S.owner[ts[0]])).length;
  return { winner: w, winnerCls: classes[w], earlyEnd: live.length <= 1, rounds, worth, classes, govEnd: S.gov, govEndCls: S.gov >= 0 ? classes[S.gov] : null,
    govRounds: S.players.map((q) => q.govRounds), nw, sets, ps: S.players.map((q) => ({ ...q.ps, props: S.owner.filter((o) => o === q.id).length, offs: S.level.reduce((a, l, i) => a + (S.owner[i] === q.id ? l : 0), 0) })), stats: S.stats, seatWinner: w };
}

function makeRentTable(scale = 3, officeMult = 18, step = 5) {
  const t = {};
  TILES.forEach((tile, i) => {
    if (tile.t !== 'prop') return;
    const raw = (tile.price / 10) * (0.5 + tile.price / 800) * scale;
    const base = Math.max(step, Math.round(raw / step) * step);
    t[i] = { base, office: base * officeMult };
  });
  return t;
}
module.exports = { BRANDS, makeRentTable, playGame, DEFAULT_CFG, TILES, GROUPS, POLICY_IDS, GROUP_TILES, rng };
