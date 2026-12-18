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

// ---------------------------------------------------------------- interactive plumbing (used only when a player is human)
// The demo replays the whole seeded game from the start for every click: human choices are stored as an answers list,
// ask() returns the next stored answer, or throws NeedInput when the game has to wait for a human. Bots never call it,
// so simulations are unchanged (same RNG order).
class NeedInput extends Error { constructor(req) { super('need input'); this.req = req; } }
// Two special answers exist for online play. 'auto' = "a bot decides this one for the absent player" (autoPick below, no RNG, so
// replays stay deterministic). 'forfeit' = the player is out for missing too many turns; only legal on a 'turn' request.
function autoPick(S, req) {
  const p = S.players[req.pid], has = (id) => req.options.some((o) => o.id === id);
  switch (req.type) {
    case 'turn': case 'again': return 'roll';
    case 'buy': { const price = TILES[p.pos].price; return p.cash >= price + 150 ? 'buy' : 'skip'; }
    case 'strike': return 'no';
    case 'sell': return 'decline';
    case 'audit': return 'accept';
    case 'claim': return 'none';                 // the claim window ran out: nobody collects
    case 'respond': return 'pay';
    default: return has('payout') ? 'payout' : req.options[0].id;
  }
}
// An option may carry `input: {min, max, def}`: the answer is then "<id>:<whole number>" (e.g. "claim:35") with the number in range.
function validAnswer(req, a) {
  a = String(a);
  for (const o of req.options) {
    if (o.input) { if (a.startsWith(o.id + ':')) { const n = a.slice(o.id.length + 1); if (/^\d{1,6}$/.test(n) && +n >= o.input.min && +n <= o.input.max) return true; } }
    else if (o.id === a) return true;
  }
  return false;
}
const typed = (a) => +a.slice(a.indexOf(':') + 1);
// seconds the claimant / disputer get in the interactive game (the UI and the online server both enforce them)
const CLAIM_SECS = 30, AUDIT_SECS = 20;
function ask(S, req) {
  if (S.ai < S.answers.length) {
    let a = S.answers[S.ai];
    if (a === 'auto') { a = autoPick(S, req); if (S.log && req.type === 'turn') L(S, req.pid, S.players[req.pid].name + ' is away: a bot plays this turn'); }
    else if (a === 'forfeit') { if (req.type !== 'turn') throw new Error('forfeit is only legal on a turn'); }
    else if (!validAnswer(req, a)) throw new Error('invalid answer "' + a + '" for ' + req.type);
    S.ai++; return a;
  }
  throw new NeedInput(req);
}
const L = (S, pid, msg, priv) => { if (S.log) S.log.push({ r: S.round, p: pid, m: msg, priv: !!priv, k: S.rollNo || 0 }); };
const r5 = (x) => Math.max(5, Math.round(x / 5) * 5);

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
  start: { poor: 650, rich: 1250 },
  lap: { poor: 300, rich: 170 },
  tax: { poor: 0, rich: 20 },               // per taxed transaction, paid to government
  strikeLimit: { poor: 2, rich: 3 },
  rentScale: 3, officeMult: [1, 18], officeCostScale: 3, factRent: [25, 50, 100, 200], maxOffice: 1,
  prisonFine: 50,
  cheat: { inflate: 0.5, vigilance: 0.35, falseAlarm: 0.03, falseFine: 100, passMinAmt: 60, fineMult: 2, govFineMult: 4 },
  cheatByClass: null,            // e.g. {poor:{rate:.2,govRate:.2},...}; default everyone honest
  buyReserve: 60, officeReserve: 150,
  tradeMult: 2.0,                // bots buy out the last tile of a set at this x price; null disables trading
  forcePolicy: null,             // null = gov draws 3 and keeps 1, the Policy tile draws 1; 'none' = no policies; or a policy id
  govEnabled: true,
  rentTable: null,              // {tileIndex:{base,office}} explicit rounded rents (see makeRentTable)
  classPerks: {},               // e.g. {rich:{officeCost:0.7,bribe:100,fineMult:0.5}}
  excludePolicies: ['taxHike'],          // policy ids removed from the deck
  levyAmt: 75,                 // Wealth Levy one-shot amount
  poorExemptTiles: false,        // poor also skips the two Income Tax tiles
  judgeClaims: false,           // vacant seat can also be claimed by landing on Judge
  passClaims: false,            // vacant seat can be claimed by passing Start
  purchaseTaxMult: 0,           // tax on bank purchases/office builds as a fraction of the normal rate (1 = user's choice, 0 = rent only)
  seatBonus: 70,                 // extra starting cash per seat index (0 = first player)
  startGov: false,              // seat is filled at game start by a random player
};

// ---------------------------------------------------------------- mods set by policies
const newMods = () => ({
  rentG: new Array(8).fill(1), factRent: 1, taxMult: 1, priceMult: 1, officeCostMult: 1, incomeTaxMult: 1,
  prisonMult: 1, catchMult: 1, fineMult: 1, lapAdd: { poor: 0, rich: 0 }, lapMult: 1,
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

function assetValue(S, p) {              // cash plus what a forced sale to the bank would raise (properties and offices at half price)
  let v = p.cash;
  for (let i = 0; i < 40; i++) if (S.owner[i] === p.id) v += TILES[i].price / 2 + (TILES[i].t === 'prop' ? S.level[i] * Math.round(OFFICE_COST[TILES[i].g] * S.cfg.officeCostScale) / 2 : 0);
  return v;
}
function pay(S, p, amt, to) {            // to = player or null (bank). returns true if fully paid
  if (amt <= 0) return true;
  // A debtor may sell assets to the bank at half price to stay afloat. If even that cannot cover a debt owed to a player,
  // nothing is sold: the debtor goes bankrupt and the creditor takes the cash and the properties.
  if (p.cash < amt && (!to || assetValue(S, p) >= amt)) liquidate(S, p, amt);
  if (p.cash >= amt) { p.cash -= amt; if (to) to.cash += amt; return true; }
  goBankrupt(S, p, to);
  return false;
}

function goBankrupt(S, p, to) {
  p.bankrupt = true;
  for (let i = 0; i < 40; i++) if (S.owner[i] === p.id && S.level[i] > 0) {   // offices are sold to the bank at half price
    p.cash += S.level[i] * Math.round(OFFICE_COST[TILES[i].g] * S.cfg.officeCostScale) / 2; S.level[i] = 0;
  }
  const props = []; for (let i = 0; i < 40; i++) if (S.owner[i] === p.id) props.push(TILES[i].name);
  if (S.log) L(S, p.id, p.name + ' is bankrupt' + (to ? ': ' + to.name + ' takes $' + Math.round(p.cash) + (props.length ? ' and ' + props.length + ' propert' + (props.length === 1 ? 'y' : 'ies') + ' (' + props.join(', ') + ')' : '') : '; everything returns to the bank'));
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

// A policy card is {id, gi?}: gi is the colour set printed on the card for the two rent policies. Active policies live in
// S.policies (at most 2). Instant policies (Wealth Levy, Bailout) act once and take no slot. Mods are rebuilt from the active list.
const POLICIES = [
  { id: 'rentControl', group: true, label: (c) => 'Rent Control: ' + BRANDS[c.gi] + ' rents are halved', mod: (m, c) => { m.rentG[c.gi] *= 0.5; }, score(S, gid, c) { const [g, o] = groupVals(S, gid, c.gi); return 0.02 * o - 0.04 * g; } },
  { id: 'rentBoom', group: true, label: (c) => 'Rent Boom: ' + BRANDS[c.gi] + ' rents x1.5', mod: (m, c) => { m.rentG[c.gi] *= 1.5; }, score(S, gid, c) { const [g, o] = groupVals(S, gid, c.gi); return 0.03 * g - 0.02 * o; } },
  { id: 'taxHike', label: () => 'Tax Hike: rent tax doubled', mod: (m) => { m.taxMult *= 2; }, score(S, gid) { return others(S, gid).reduce((a, q) => a + S.cfg.tax[q.cls], 0) * 0.8; } },
  { id: 'taxHoliday', label: () => 'Tax Holiday: no rent tax', mod: (m) => { m.taxMult *= 0; }, score() { return -50; } },
  { id: 'factLevy', label: () => 'Resource Levy: resource rents x1.5', mod: (m) => { m.factRent *= 1.5; }, score(S, gid) { return factCount(S, gid) >= 2 ? 12 : -4; } },
  { id: 'landSale', label: () => 'Land Sale: properties cost 20% less', mod: (m) => { m.priceMult *= 0.8; }, score() { return 6; } },
  { id: 'buildStimulus', label: () => 'Build Stimulus: offices cost half', mod: (m) => { m.officeCostMult *= 0.5; }, score() { return -10; } },
  { id: 'austerity', label: () => 'Austerity: income tax tiles doubled', mod: (m) => { m.incomeTaxMult *= 2; }, score(S, gid) { return 3 * others(S, gid).filter((q) => q.cls !== 'poor').length; } },
  { id: 'toughOnCrime', label: () => 'Tough on Crime: prison fine doubled', mod: (m) => { m.prisonMult *= 2; }, score() { return 4; } },
  { id: 'welfare', label: () => 'Welfare: poor lap bonus +$100', mod: (m) => { m.lapAdd.poor += 100; }, score(S, gid) { return gid >= 0 && S.players[gid].cls === 'poor' ? 30 : -10; } },
  { id: 'audit', label: () => 'Audit: cheaters are caught twice as often', mod: (m) => { m.catchMult *= 2; }, score(S, gid) { return gid >= 0 && S.players[gid].govCheatRate > 0 ? -20 : 5; } },
  { id: 'amnesty', label: () => 'Amnesty: cheating fines halved', mod: (m) => { m.fineMult *= 0.5; }, score(S, gid) { return gid >= 0 && S.players[gid].govCheatRate > 0 ? 15 : -5; } },
  { id: 'lapStimulus', label: () => 'Lap Stimulus: lap bonuses x1.5', mod: (m) => { m.lapMult *= 1.5; }, score() { return -5; } },
  { id: 'wealthLevy', once: true, label: (c, S) => 'Wealth Levy (instant): the richest rival pays you $' + S.cfg.levyAmt, score() { return 120; },
    act(S, gid) { const r = others(S, gid).sort((a, b) => b.cash - a.cash)[0]; if (r && gid >= 0 && r.cash > 300) { const amt = S.cfg.levyAmt; r.cash -= amt; S.players[gid].cash += amt; S.stats.leviesPaid++; L(S, gid, r.name + ' pays the $' + amt + ' wealth levy to ' + S.players[gid].name); } } },
  { id: 'bailout', once: true, label: () => 'Bailout (instant): the poorest player gets $150', score(S, gid) { const poorest = alive(S).sort((a, b) => a.cash - b.cash)[0]; return poorest && poorest.id === gid ? 100 : -20; },
    act(S) { const p = alive(S).sort((a, b) => a.cash - b.cash)[0]; if (p) { p.cash += 150; L(S, p.id, p.name + ' receives the $150 bailout'); } } },
];
const POLICY_IDS = POLICIES.map((p) => p.id);
const POL = Object.fromEntries(POLICIES.map((p) => [p.id, p]));
const policyLabel = (S, c) => POL[c.id].label(c, S);
const MAX_POLICIES = 2;

function recomputeMods(S) { const m = newMods(); for (const c of S.policies) POL[c.id].mod(m, c); S.mods = m; }
function policyPool(S) {                       // the deck: every allowed policy that is not currently in force
  const active = S.policies.map((c) => c.id);
  return POLICIES.filter((p) => !S.cfg.excludePolicies.includes(p.id) && !active.includes(p.id));
}
const makeCard = (S, def) => (def.group ? { id: def.id, gi: Math.floor(S.R() * 8) } : { id: def.id });

// A card takes effect. With two policies already in force the drawer (who < 0: nobody, the oldest goes) picks one to replace.
function enact(S, card, who) {
  const def = POL[card.id], name = who >= 0 ? S.players[who].name : 'Caretaker';
  if (def.once) { L(S, who, name + ' enacts ' + policyLabel(S, card)); def.act(S, who); return; }
  if (S.policies.length >= MAX_POLICIES) {
    let idx = 0;
    if (who >= 0 && S.players[who].human) {
      const pick = ask(S, { type: 'replace', pid: who, prompt: 'Two policies are already in force. Which one does ' + policyLabel(S, card) + ' replace?', card: policyLabel(S, card),
        options: S.policies.map((c, i) => ({ id: 'r' + i, label: 'Replace ' + policyLabel(S, c) })) });
      idx = +pick.slice(1);
    } else if (who >= 0) {
      let best = 1e9; S.policies.forEach((c, i) => { const sc = POL[c.id].score(S, who, c); if (sc < best) { best = sc; idx = i; } });
    }
    L(S, who, name + ' replaces ' + policyLabel(S, S.policies[idx]));
    S.policies.splice(idx, 1);
  }
  S.policies.push(card); recomputeMods(S);
  L(S, who, name + ' enacts ' + policyLabel(S, card));
}
// Government draws three cards, keeps one (the other two go back to the deck).
function govDraw(S, p) {
  const c = S.cfg;
  if (c.forcePolicy === 'none') return;
  if (c.forcePolicy && c.forcePolicy !== 'random') { enact(S, makeCard(S, POL[c.forcePolicy]), p.id); return; }
  const pool = policyPool(S), hand = [];
  const n = c.forcePolicy === 'random' ? 1 : Math.min(3, pool.length);
  for (let k = 0; k < n; k++) { const d = pool.splice(Math.floor(S.R() * pool.length), 1)[0]; hand.push(makeCard(S, d)); }
  if (!hand.length) return;
  let chosen = hand[0];
  if (hand.length > 1) {
    if (p.human) {
      const id = ask(S, { type: 'policy', pid: p.id, prompt: 'You are the government. You drew three policies. Keep one; the others go back to the deck.', options: hand.map((h) => ({ id: h.id, label: policyLabel(S, h) })) });
      chosen = hand.find((h) => h.id === id);
    } else { let best = -1e9; for (const h of hand) { const sc = POL[h.id].score(S, p.id, h); if (sc > best) { best = sc; chosen = h; } } }
  }
  enact(S, chosen, p.id);
}
// Policy tile: draw one card; it takes effect at once.
function policyTile(S, p) {
  if (S.cfg.forcePolicy) return;
  const pool = policyPool(S); if (!pool.length) return;
  const card = makeCard(S, sample(S, pool));
  L(S, p.id, p.name + ' draws a Policy card');
  enact(S, card, p.id);
}

// ---------------------------------------------------------------- government
function becomeGov(S, p) {
  if (!S.cfg.govEnabled) return;
  S.gov = p.id; S.strikes = 0; S.stats.govTerms++; p.govSince = S.round;
  L(S, p.id, p.name + ' becomes the government');
  govDraw(S, p);
}
function caretaker(S) {
  if (S.cfg.forcePolicy) return;
  const pool = policyPool(S); if (!pool.length) return;
  enact(S, makeCard(S, sample(S, pool)), -1);
}
function removeGov(S) {
  if (S.gov < 0) return;
  S.stats.govEnds++;
  L(S, S.gov, S.players[S.gov].name + ' loses the government seat');
  S.gov = -1; S.strikes = 0;
  caretaker(S);                            // vacant seat: one free policy is drawn at random
}
function giveStrike(S) {
  if (S.gov < 0) return;
  S.strikes++; S.stats.strikes++;
  L(S, S.gov, 'Strike ' + S.strikes + '/' + S.cfg.strikeLimit[S.players[S.gov].cls] + ' against ' + S.players[S.gov].name);
  if (S.strikes >= S.cfg.strikeLimit[S.players[S.gov].cls]) removeGov(S);
}

// ---------------------------------------------------------------- cheating-aware settlement
function cheatRates(S, p) {
  const m = S.cfg.cheatByClass; if (!m || p.human) return [0, 0];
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
    if (S.log) L(S, cheater.id, cheater.name + ' was caught cheating at ' + tileLabel(payer.pos) + ' and is fined');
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
    if (S.log) L(S, accuser.id, accuser.name + ' wrongly accuses ' + accused.name + ' and pays a $' + c.falseFine + ' penalty');
    if (!pay(S, payer, amt, owner)) return;
    pay(S, accuser, c.falseFine, accused);
    return;
  }
  // unchallenged: money moves at the claimed amount
  if (cheater) { st.cheatNet[cheater.cls] += delta; }
  pay(S, payer, claim, owner);
}

// ---- rent settlement when at least one side is human. Hidden information: ownership is public, offices are not, so the only
// believable overcharge is claiming an office rent on a full set that has none. A payer can also underpay.
// Every deviation from the true rent can be challenged by the other side; wrong challenges cost the challenger falseFine.
function settleHuman(S, payer, owner, amt) {
  const c = S.cfg.cheat, i = payer.pos, t = TILES[i], st = S.stats;
  payer.ps.rentOut += amt; owner.ps.rentIn += amt;
  const govFine = (cheater) => (cheater.id === S.gov ? c.govFineMult : c.fineMult);
  const caught = (cheater, victim, delta) => {
    const fine = Math.round(delta * govFine(cheater) * S.mods.fineMult);
    st.caught++; if (cheater.id === S.gov) st.govCaught++;
    L(S, cheater.id, cheater.name + ' was caught cheating by $' + delta + ' and pays a $' + fine + ' fine to ' + victim.name);
    pay(S, cheater, fine, victim);
    if (cheater.id === S.gov && S.gov === cheater.id && !cheater.bankrupt) giveStrike(S);
  };
  // 1) the owner states a claim. A human owner has to ask for the rent (CLAIM_SECS); not asking means no rent. The amount is typed:
  //    claiming more than the true rent is the cheat, and it can be challenged.
  const canOffice = t.t === 'prop' && S.level[i] === 0 && hasSet(S, owner.id, t.g);
  const officeClaim = canOffice ? Math.max(amt + 5, Math.round(S.cfg.rentTable[i].office * S.mods.rentG[t.g])) : 0;
  const passClaim = amt + r5(amt * c.inflate);
  let claim = amt, kind = 'honest';
  if (owner.human) {
    const opts = [{ id: 'claim', label: 'Claim rent', input: { min: 0, max: Math.max(999, amt * 3), def: amt } }];
    if (owner.passes.includes('overcharge')) opts.push({ id: 'pass', label: 'Use your Overcharge card: claim $' + passClaim + ' with no risk' });
    opts.push({ id: 'none', label: 'Let it go: collect nothing' });
    const a = ask(S, { type: 'claim', pid: owner.id, prompt: payer.name + ' landed on ' + t.name + '. Ask for the rent before the timer runs out.', tile: i, owed: amt, options: opts, timer: CLAIM_SECS });
    if (a === 'pass') { claim = passClaim; kind = 'pass'; takePass(owner, 'overcharge'); st.passUsed++; }
    else if (a === 'none' || typed(a) === 0) { L(S, owner.id, owner.name + ' did not claim the rent: ' + payer.name + ' pays nothing for ' + t.name); return; }
    else { claim = typed(a); if (claim > amt) { kind = 'office'; st.cheatTries++; if (owner.id === S.gov) st.govCheatTries++; } }
    L(S, owner.id, owner.name + ' claims $' + claim + ' from ' + payer.name + ' for ' + t.name);
  } else {
    const [or, og] = cheatRates(S, owner), rate = S.gov === owner.id ? og : or;
    if (amt >= c.passMinAmt && owner.passes.includes('overcharge')) { takePass(owner, 'overcharge'); st.passUsed++; claim = passClaim; kind = 'pass'; }
    else if (canOffice && rate > 0 && S.R() < rate) { claim = officeClaim; kind = 'office'; st.cheatTries++; if (owner.id === S.gov) st.govCheatTries++; }
  }
  // 2) the payer responds: pay, challenge, or pay a different amount (typed)
  let action = 'pay', typedPaid = null;
  const lie = claim > amt;
  if (payer.human) {
    const under = Math.max(0, claim - r5(claim * c.inflate));
    const opts = [{ id: 'pay', label: 'Pay $' + claim }, { id: 'paycustom', label: 'Pay a different amount', input: { min: 0, max: claim, def: claim }, risky: true },
      { id: 'challenge', label: 'Challenge the claim (wrong = you pay $' + c.falseFine + ' to ' + owner.name + ')' }];
    if (payer.passes.includes('underpay') && claim >= 20) opts.push({ id: 'passunder', label: 'Use your Underpay card: pay only $' + under + ' with no risk' });
    action = ask(S, { type: 'respond', pid: payer.id, prompt: owner.name + ' claims $' + claim + ' rent for ' + t.name + '.', tile: i, claim, options: opts });
    if (action.startsWith('paycustom:')) { typedPaid = typed(action); action = typedPaid >= claim ? 'pay' : 'underpay'; }
  } else {
    const [pr, pg] = cheatRates(S, payer), rate = S.gov === payer.id ? pg : pr;
    if (claim >= c.passMinAmt && payer.passes.includes('underpay')) action = 'passunder';
    else {
      const p = lie && kind !== 'pass' ? Math.min(1, c.vigilance * S.mods.catchMult) : c.falseAlarm;
      if (S.R() < p) action = 'challenge';
      else if (rate > 0 && claim >= 20 && S.R() < rate) action = 'underpay';
    }
  }
  // 3) resolve
  if (action === 'challenge') {
    st.challenges = (st.challenges || 0) + 1;
    if (lie && kind !== 'pass') {
      L(S, payer.id, payer.name + ' challenges ' + owner.name + ': the office claim was a lie (true rent $' + amt + ')');
      if (!pay(S, payer, amt, owner)) return;
      caught(owner, payer, claim - amt);
    } else {
      L(S, payer.id, payer.name + ' challenges ' + owner.name + ' wrongly: the claim of $' + claim + ' stood');
      if (!pay(S, payer, claim, owner)) return;
      pay(S, payer, c.falseFine, owner);
    }
    return;
  }
  if (action === 'pay') { L(S, payer.id, payer.name + ' pays ' + owner.name + ' $' + claim + ' rent at ' + t.name); if (lie && kind === 'office') st.cheatNet[owner.cls] += claim - amt; pay(S, payer, claim, owner); return; }
  if (action === 'passunder') { takePass(payer, 'underpay'); st.passUsed++; }
  const paid = typedPaid != null ? typedPaid : Math.max(0, claim - r5(claim * c.inflate));
  if (action === 'underpay') st.cheatTries++;
  // underpaid: the owner may challenge
  const short = amt - paid;
  if (action === 'underpay' && short > 0) {
    let go;
    if (owner.human) go = ask(S, { type: 'audit', pid: owner.id, prompt: payer.name + ' paid you only $' + paid + ' for ' + t.name + '. Your rent was $' + amt + '.', tile: i, options: [{ id: 'accept', label: 'Accept $' + paid }, { id: 'challenge', label: 'Challenge: demand the full $' + amt }], timer: AUDIT_SECS }) === 'challenge';
    else go = S.R() < Math.min(1, c.vigilance * S.mods.catchMult);
    if (go) { L(S, owner.id, owner.name + ' challenges ' + payer.name + ' for underpaying'); if (!pay(S, payer, amt, owner)) return; caught(payer, owner, short); return; }
  }
  L(S, payer.id, payer.name + ' pays ' + owner.name + ' only $' + paid + ' at ' + t.name);
  pay(S, payer, paid, owner);
}

function collectTax(S, payer, mult = 1) {
  if (S.gov < 0 || payer.id === S.gov || payer.bankrupt) return;
  const base = Math.round(S.cfg.tax[payer.cls] * S.mods.taxMult * mult);
  if (base <= 0) return;
  if (payer.passes.includes('taxDodge') && takePass(payer, 'taxDodge')) { S.stats.passUsed++; S.stats.passNet[payer.cls] += base; return; }
  const gp = S.players[S.gov];
  if (gp.passes.includes('taxSkim') && takePass(gp, 'taxSkim')) { S.stats.passUsed++; S.stats.passNet[gp.cls] += base; S.stats.taxIncome += 2 * base; pay(S, payer, 2 * base, gp); return; }
  S.stats.taxIncome += base; payer.ps.taxPaid += base; gp.ps.taxIn += base;
  L(S, payer.id, payer.name + ' pays $' + base + ' tax to the government');
  settleTax(S, payer, S.players[S.gov], base);
}
function settleTax(S, payer, gov, amt) {
  const c = S.cfg.cheat, st = S.stats;
  const [, og] = cheatRates(S, gov);
  if (og > 0 && !S.cfg.noTaxCheat && S.R() < og) {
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
const CHEATCARDS = [{ pass: 'overcharge' }, { pass: 'overcharge' }, { pass: 'underpay' }, { pass: 'underpay' }, { pass: 'taxDodge' }, { pass: 'taxSkim' }];

const DECK_NAME = { karma: 'Karma', cheat: 'Cheat' };
function cardText(card) {
  if (card.n) return card.n + ': ' + cardText({ ...card, n: undefined });
  if (card.pass) return { overcharge: 'Overcharge card: next time you collect rent you may claim extra with no risk', underpay: 'Underpay card: next time you owe rent you may pay less with no risk', taxDodge: 'Tax Dodge card: your next rent tax is waived', taxSkim: 'Tax Skim card: as government, your next tax collection is doubled' }[card.pass];
  if (card.m) return card.m > 0 ? 'Collect $' + card.m : 'Pay $' + (-card.m);
  if (card.toGov !== undefined) return 'Pay $' + card.toGov + ' to the government';
  if (card.each !== undefined) return card.each > 0 ? 'Collect $' + card.each + ' from every player' : 'Pay $' + (-card.each) + ' to every player';
  if (card.adv !== undefined) return card.adv === TILE_JUDGE ? 'Advance to the Judge' : 'Advance to Double Down';
  if (card.prison) return 'Go to Prison';
  if (card.back) return 'Go back ' + card.back + ' spaces';
  return 'Gamble';
}
function drawCard(S, p, deck, kind) {
  const card = sample(S, deck);
  if (S.log) L(S, p.id, p.name + ' draws a ' + DECK_NAME[kind] + ' card: ' + cardText(card));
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
  if (lapped) { p.cash += lapBonus(S, p); S.stats.lapPaid[p.cls] += lapBonus(S, p); L(S, p.id, p.name + ' passes Double Down and collects a $' + lapBonus(S, p) + ' lap bonus'); }
  p.pos = np;
  if (lapped && np !== 0 && S.cfg.passClaims && S.gov < 0) becomeGov(S, p);
  land(S, p);
}
function goToPrison(S, p) { L(S, p.id, p.name + ' goes to Prison'); p.pos = TILE_PRISON; p.prison = 3; p.doubles = 0; }

function buyDecision(S, p, price) {
  price = Math.round(price * perk(S, p, 'priceMult', 1));
  const taxTo = (S.gov >= 0 && S.gov !== p.id) ? S.cfg.tax[p.cls] * S.mods.taxMult * S.cfg.purchaseTaxMult : 0;
  return p.cash - price - taxTo >= S.cfg.buyReserve;
}
function buy(S, p, i) {
  const price = Math.round(TILES[i].price * S.mods.priceMult * perk(S, p, 'priceMult', 1));
  pay(S, p, price, null); if (p.bankrupt) return;
  S.owner[i] = p.id; S.level[i] = 0; p.ps.bought++;
  L(S, p.id, p.name + ' buys ' + TILES[i].name + ' for $' + price);
  collectTax(S, p, S.cfg.purchaseTaxMult);
}

const TILE_LABEL = { start: 'Double Down', karma: 'Karma', policy: 'Policy', cheat: 'Cheat', prison: 'Prison (just visiting)', judge: 'the Judge', gotoprison: 'Go to Prison', taxpct: 'Income Tax (10% of cash)', taxflat: 'Income Tax ($75)' };
const tileLabel = (i) => TILES[i].name && TILES[i].t !== 'start' ? TILES[i].name : TILE_LABEL[TILES[i].t];
function strikeOrNot(S, p) {
  if (p.human) {
    const g = S.players[S.gov];
    if (ask(S, { type: 'strike', pid: p.id, prompt: 'Give ' + g.name + ' (government) a strike? They have ' + S.strikes + '/' + S.cfg.strikeLimit[g.cls] + '.', options: [{ id: 'yes', label: 'Give a strike' }, { id: 'no', label: 'Not now' }] }) === 'yes') giveStrike(S);
  } else giveStrike(S);
}
function land(S, p) {
  if (S.over || p.bankrupt) return;
  const t = TILES[p.pos], c = S.cfg;
  if (S.log) { if (S.last && S.last.pid === p.id) S.last.tile = p.pos; L(S, p.id, p.name + ' lands on ' + tileLabel(p.pos)); }
  switch (t.t) {
    case 'start':
      if (S.gov < 0) becomeGov(S, p); else if (S.gov !== p.id) strikeOrNot(S, p);
      break;
    case 'judge':
      if (S.gov < 0 && c.judgeClaims) becomeGov(S, p);
      else if (S.gov >= 0 && S.gov !== p.id) strikeOrNot(S, p);
      break;
    case 'prop': case 'fact': {
      const o = S.owner[p.pos];
      if (o < 0) {
        const price = Math.round(t.price * S.mods.priceMult * perk(S, p, 'priceMult', 1));
        if (p.human) {
          if (p.cash >= price && ask(S, { type: 'buy', pid: p.id, prompt: 'Buy ' + t.name + ' for $' + price + '?', tile: p.pos, price, options: [{ id: 'buy', label: 'Buy for $' + price }, { id: 'skip', label: 'Skip' }] }) === 'buy') buy(S, p, p.pos);
        } else if (buyDecision(S, p, Math.round(t.price * S.mods.priceMult))) buy(S, p, p.pos);
      }
      else if (o !== p.id && !S.players[o].bankrupt) {
        const owner = S.players[o];
        if (p.human || owner.human) settleHuman(S, p, owner, rentOf(S, p.pos)); else settle(S, p, owner, rentOf(S, p.pos), 'rent');
        if (!p.bankrupt) collectTax(S, p);
      }
      break;
    }
    case 'taxpct': if (!(c.poorExemptTiles && p.cls === 'poor')) pay(S, p, Math.round(p.cash * t.pct * S.mods.incomeTaxMult), null); break;
    case 'taxflat': if (!(c.poorExemptTiles && p.cls === 'poor')) pay(S, p, Math.round(t.amt * S.mods.incomeTaxMult), null); break;
    case 'karma': drawCard(S, p, KARMA, 'karma'); break;
    case 'policy': policyTile(S, p); break;
    case 'cheat': drawCard(S, p, CHEATCARDS, 'cheat'); break;
    case 'gotoprison': goToPrison(S, p); break;   // the Prison corner itself (tile 10) is only a visit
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
    if (S.players[q].human && ask(S, { type: 'sell', pid: q, prompt: p.name + ' offers $' + offer + ' for ' + TILES[gap].name + ' (list price $' + TILES[gap].price + ') to complete a set.', tile: gap, options: [{ id: 'accept', label: 'Sell for $' + offer }, { id: 'decline', label: 'Decline' }] }) !== 'accept') continue;
    L(S, p.id, p.name + ' buys ' + TILES[gap].name + ' from ' + S.players[q].name + ' for $' + offer);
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

function turnHuman(S, p) {
  const c = S.cfg;
  for (let guard = 0; guard < 40; guard++) {
    const opts = [];
    if (S.gov !== p.id) {
      for (let g = 0; g < 8; g++) if (hasSet(S, p.id, g)) for (const i of GROUP_TILES[g]) if (S.level[i] < c.maxOffice) {
        const cost = Math.round(OFFICE_COST[g] * c.officeCostScale * S.mods.officeCostMult);
        if (p.cash >= cost) opts.push({ id: 'build:' + i, label: 'Open an office on ' + TILES[i].name + ' ($' + cost + ')', tile: i });
      }
    }
    if (c.tradeMult != null) for (let g = 0; g < 8; g++) {
      const tiles = GROUP_TILES[g];
      if (tiles.filter((i) => S.owner[i] === p.id).length !== tiles.length - 1) continue;
      const gap = tiles.find((i) => S.owner[i] !== p.id), q = S.owner[gap];
      if (q < 0 || S.players[q].bankrupt || S.level[gap] > 0) continue;
      const offer = Math.round(TILES[gap].price * c.tradeMult);
      if (p.cash >= offer) opts.push({ id: 'buyout:' + gap, label: 'Offer $' + offer + ' to ' + S.players[q].name + ' for ' + TILES[gap].name + ' (completes your set)', tile: gap });
    }
    const fine = Math.round(c.prisonFine * S.mods.prisonMult);
    if (p.prison > 0) { opts.push({ id: 'payout', label: 'Pay $' + fine + ' to leave Prison' }); opts.push({ id: 'roll', label: 'Roll for doubles to leave Prison (' + p.prison + ' tries left)' }); }
    else opts.push({ id: 'roll', label: 'Roll the dice' });
    const a = ask(S, { type: 'turn', pid: p.id, prompt: p.name + ', your turn.', options: opts });
    if (a === 'forfeit') { L(S, p.id, p.name + ' missed too many turns and is out of the game'); goBankrupt(S, p, null); return; }
    if (a === 'roll') break;
    if (a === 'payout') { L(S, p.id, p.name + ' pays $' + fine + ' to leave Prison'); pay(S, p, fine, null); if (p.bankrupt) return; p.prison = 0; continue; }
    if (a.startsWith('build:')) {
      const i = +a.slice(6), g = TILES[i].g, cost = Math.round(OFFICE_COST[g] * c.officeCostScale * S.mods.officeCostMult);
      pay(S, p, cost, null); S.level[i]++; S.stats.offices++; p.ps.offices++; L(S, p.id, 'You open an office on ' + TILES[i].name + ' (hidden from the others)', true);
      if (p.bankrupt) return; continue;
    }
    if (a.startsWith('buyout:')) {
      const gap = +a.slice(7), q = S.owner[gap], offer = Math.round(TILES[gap].price * c.tradeMult);
      if (S.players[q].human && ask(S, { type: 'sell', pid: q, prompt: p.name + ' offers $' + offer + ' for ' + TILES[gap].name + ' (list price $' + TILES[gap].price + ') to complete a set.', tile: gap, options: [{ id: 'accept', label: 'Sell for $' + offer }, { id: 'decline', label: 'Decline' }] }) !== 'accept') { L(S, q, S.players[q].name + ' declines the offer'); continue; }
      L(S, p.id, p.name + ' buys ' + TILES[gap].name + ' from ' + S.players[q].name + ' for $' + offer);
      p.cash -= offer; S.players[q].cash += offer; S.owner[gap] = p.id; S.stats.trades++; p.ps.trades++;
    }
  }
  let doublesInRow = 0;
  for (;;) {
    if (S.over || p.bankrupt) return;
    const [total, dbl] = roll(S);
    S.rollNo = (S.rollNo || 0) + 1; S.last = { pid: p.id, total, dbl, k: S.rollNo, tile: -1 };
    L(S, p.id, p.name + ' rolls ' + total + (dbl ? ' (doubles)' : ''));
    if (p.prison > 0) {
      const fine = Math.round(c.prisonFine * S.mods.prisonMult);
      if (dbl) { p.prison = 0; move(S, p, total); return; }
      p.prison--;
      if (p.prison === 0) { L(S, p.id, p.name + ' serves the sentence and pays $' + fine); pay(S, p, fine, null); if (!p.bankrupt) move(S, p, total); }
      return;
    }
    if (dbl) { doublesInRow++; if (doublesInRow === 3) { goToPrison(S, p); return; } }
    move(S, p, total);
    if (S.over || p.bankrupt || p.prison > 0 || !dbl) return;
    ask(S, { type: 'again', pid: p.id, prompt: 'Doubles! Roll again.', options: [{ id: 'roll', label: 'Roll again' }] });
  }
}

function tryBribe(S, p) {                       // class perk: pay the bank to wipe a strike off your own government
  const cost = perk(S, p, 'bribe', 0);
  if (!cost || S.gov !== p.id || S.strikes < 1) return;
  if (S.strikes >= S.cfg.strikeLimit[p.cls] - 1 && p.cash > cost + 300) { p.cash -= cost; S.strikes--; S.stats.bribes++; p.ps.bribes++; }
}
function turn(S, p) {
  if (p.human) return turnHuman(S, p);
  tryBribe(S, p); tryBuyout(S, p); tryBuild(S, p);
  let doublesInRow = 0;
  for (;;) {
    if (S.over || p.bankrupt) return;
    const [total, dbl] = roll(S);
    if (S.log) { S.rollNo = (S.rollNo || 0) + 1; S.last = { pid: p.id, total, dbl, k: S.rollNo, tile: -1 }; L(S, p.id, p.name + ' rolls ' + total + (dbl ? ' (doubles)' : '')); }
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
    bribes: 0, passDrawn: 0, passUsed: 0, passNet: { poor: 0, rich: 0 }, cheatTries: 0, caught: 0, govCheatTries: 0, govCaught: 0, cheatNet: { poor: 0, rich: 0 }, lapPaid: { poor: 0, rich: 0 } };
}
function setupGame(cfgIn, classes, seed, meta) {
  meta = meta || {};
  const cfg = Object.assign({}, DEFAULT_CFG, cfgIn);
  if (!cfg.rentTable) cfg.rentTable = makeRentTable(cfg.rentScale, cfg.officeMult[1]);
  const S = { cfg, R: rng(seed), round: 0, owner: new Array(40).fill(-1), level: new Array(40).fill(0), gov: -1, strikes: 0,
    mods: newMods(), policies: [], players: [], stats: newStats(), over: false, answers: [], ai: 0, log: null, nw: { 10: null, 20: null } };
  classes.forEach((cls, i) => S.players.push({ id: i, name: (meta.names && meta.names[i]) || 'P' + (i + 1), human: !!(meta.humans && meta.humans[i]), cls, cash: cfg.start[cls] + cfg.seatBonus * i, pos: 0, prison: 0, bankrupt: false, passes: [], ps: { bought: 0, offices: 0, trades: 0, bribes: 0, rentIn: 0, rentOut: 0, taxPaid: 0, taxIn: 0 }, govRounds: 0, govCheatRate: cheatRates(S, { cls })[1] }));
  return S;
}
function runLoop(S) {
  const cfg = S.cfg;
  if (cfg.startGov) becomeGov(S, S.players[Math.floor(S.R() * S.players.length)]);
  S.rounds = 0;
  for (S.round = 1; S.round <= cfg.rounds && !S.over; S.round++) {
    for (const p of S.players) { if (p.bankrupt || S.over) continue; turn(S, p); }
    if (S.gov >= 0) S.players[S.gov].govRounds++;
    S.rounds = S.round;
    if (S.round === 10 || S.round === 20) S.nw[S.round] = S.players.map((q) => (q.bankrupt ? 0 : netWorth(S, q)));
  }
}
function finishGame(S) {
  const classes = S.players.map((q) => q.cls), nw = S.nw, rounds = S.rounds;
  const live = alive(S);
  const worth = S.players.map((q) => (q.bankrupt ? -1 : netWorth(S, q)));
  let w = 0; worth.forEach((x, i) => { if (x > worth[w]) w = i; });
  const sets = GROUP_TILES.filter((ts) => S.owner[ts[0]] >= 0 && ts.every((i) => S.owner[i] === S.owner[ts[0]])).length;
  return { winner: w, winnerCls: classes[w], earlyEnd: live.length <= 1, rounds, worth, classes, govEnd: S.gov, govEndCls: S.gov >= 0 ? classes[S.gov] : null,
    govRounds: S.players.map((q) => q.govRounds), nw, sets, ps: S.players.map((q) => ({ ...q.ps, props: S.owner.filter((o) => o === q.id).length, offs: S.level.reduce((a, l, i) => a + (S.owner[i] === q.id ? l : 0), 0) })), stats: S.stats, seatWinner: w };
}
function playGame(cfgIn, classes, seed) {
  const S = setupGame(cfgIn, classes, seed);
  runLoop(S);
  return finishGame(S);
}

// ---------------------------------------------------------------- interactive API (demo)
// replay(): re-runs the seeded game from the start with the stored human answers. Returns the state at the first
// point where a human must decide ({S, pending}) or, when the game is over, pending = null and S.result is set.
function replay(cfgIn, classes, seed, meta, answers) {
  const S = setupGame(cfgIn, classes, seed, meta);
  S.answers = answers || []; S.ai = 0; S.log = [];
  let pending = null;
  try { runLoop(S); } catch (e) { if (e instanceof NeedInput) pending = e.req; else throw e; }
  if (!pending) S.result = finishGame(S);
  return { S, pending };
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
module.exports = { validAnswer, CLAIM_SECS, AUDIT_SECS, policyText: policyLabel, _t: { setupGame, pay, land, KARMA, assetValue, enact, govDraw, policyTile, policyPool, POL }, BRANDS, makeRentTable, playGame, replay, NeedInput, OFFICE_COST, tileLabel, TILE_JUDGE, DEFAULT_CFG, TILES, GROUPS, POLICY_IDS, GROUP_TILES, rng };
