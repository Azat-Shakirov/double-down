# Double Down

Rules engine and balance simulations for **Double Down**, a Monopoly-like board game about businesses, government and cheating. The same `src/engine.js` will drive the online demo, so balance results carry over.

## Layout
| Path | Purpose |
|---|---|
| `src/engine.js` | Pure, seeded rules engine (board, classes, government/strikes, tax, cheating, decks, offices) |
| `src/sim.js` | Monte Carlo batch runner and metrics (win rate by class, seat order, government lift, fingerprints) |
| `src/tune.js` | Coordinate-descent tuner (cash in $50 steps, lap/seat bonus in $10 steps) |
| `config/` | Tuned parameter sets, `recommended.json`, round-number `property_table.csv` |
| `tests/balance.test.js` | Regression tests that encode the design targets (`npm test`, about 1 minute) |
| `tests/report.js` | Human-readable report for a config (`npm run report`) |
| `src/room.js` | Online rooms: lobby, per-player views, idle-player rule (store-agnostic) |
| `src/store.js` | Room storage: in-memory (local/tests) or Upstash Redis over REST |
| `api/room.js` | Vercel serverless function, one POST endpoint `/api/room` |
| `server/local.js` | Local server for `demo/` plus the same API (`npm run serve`) |
| `docs/RESULTS.md` | Findings log, newest first |

## Commands
```
npm test                    # balance regression suite (N=20000 games per check; N=50000 npm test for tighter)
npm run report              # poor/rich balance report incl. class fingerprints
npm run tune                # re-tune cash/lap/seat values
```

## Adding a test
Add a `test(...)` block to `tests/balance.test.js` (or a new `tests/*.test.js`; update the `test` script glob in `package.json`). Use `run(cfg, mode)` with modes `'3'` (one of each class), `'4'`, `'2pr'`, `'3b'`, `'4b'`. Every design target lives in the thresholds, so a failing test means a rules change moved a balance number: re-tune or change the target on purpose.

## Modelling assumptions (verify with real playtests)
- Bots play every class identically (buy if cash stays above a reserve, build offices on full sets, buy out the last tile of a set at 2x price, strike the government on Start/Judge).
- Karma and Policy decks are placeholder cards with about zero expected value. The Cheat deck holds Cheat Pass cards (one unpunished cheat action).
- No mortgages. One office per property, needs the full set. Government cannot build.
- "Challenge rate" (vigilance) is a parameter; in the digital game it depends on UI friction and human attention.

## Playable demo

`demo/index.html` is a single self-contained page: 2 to 6 seats, any mix of humans (hot-seat on one device) and bots, or online rooms (below). It is built from the engine:

```
npm run build:demo     # inlines src/engine.js into demo/template.html -> demo/index.html
```

How it works: the game is event-sourced. Human choices are stored as a list of answers and every click re-runs the whole seeded game from the start (`replay()` in `src/engine.js`). That makes Undo free (drop the last answer) and keeps bots deterministic. Offices are hidden from other players, so claiming office rent is a bluff the payer can challenge.

Rent flow between players (interactive game): property cards are private. Everyone sees the buying price; only the owner reads the rents (the rulebook prints prices only). When someone lands on a property its owner has 30 s to type the rent they ask for; no claim means no rent. Asking for more than the card says is a cheat. The payer pays the claim, challenges it, or types a smaller amount; a smaller payment is a cheat that the owner can dispute within 20 s, and when the timer runs out the payment stands. The centre of the board shows the last roll and the running countdown. Answers with a typed amount look like `claim:35` or `paycustom:1` and are range-checked by `validAnswer()` in the engine, on the server as well. Bots keep their old fixed-size cheats, so the balance simulations are unchanged. Privacy of the cards is a display rule only: the rent table is part of the page's script and of this public repo (`config/property_table.csv`), so a determined player can look it up.

Tests: `npm test` runs the balance suite (`tests/balance.test.js`) and the interactive suite (`tests/replay.test.js`).

## Online play (several devices)

Players open the site, one creates a room, the others join with the five-letter code or the invite link. The host picks 2 to 6 seats; empty seats play as bots.

How it works
- **The server is the referee.** The game state lives in one Redis key per room: the seed (server-side only) and the list of answers. Every request replays the game with `replay()` and sends each player only what they may see (`sanitize()` in `src/room.js`): other players' offices and private log lines, the seed and the answers never leave the server. Everything is revealed when the game ends.
- **Polling, no websockets.** Clients poll `POST /api/room {op:"state", v}` about every 1.5 s (3 s on their own turn); an unchanged room answers with a tiny `unchanged` reply. Vercel functions cannot hold connections open, and polling keeps the free tier enough.
- **Safe concurrent writes.** Each room has a revision counter; a write only succeeds if the revision is unchanged (a Lua compare-and-set in Redis). Two players acting in the same instant cannot overwrite each other; the loser re-reads and retries. A stale click (screen out of date) is ignored.
- **Players who disappear.** A decision that nobody makes for 90 s (45 s off-turn) is answered by a bot (`'auto'` answer in the engine). Seats that look away (tab closed, or a missed turn) are timed out after 30 s / 8 s. Missing a turn counts one strike against the seat; any real action resets the count; **3 missed turns in a row = bankrupt, properties go back to the bank** (`'forfeit'` answer). Timeouts are applied lazily by whoever polls next, so nothing runs while the whole table is gone.
- **Joining.** Names (max 14 chars) are cleaned and made unique. The token that proves who you are is random, stored on the device (`localStorage`) and only its SHA-256 hash is stored on the server, so a reload or a closed tab rejoins the same seat.
- Rooms expire 24 h after the last write.
- **Abuse protection (best effort).** Malformed room codes and tokens are rejected before Redis is touched; creating rooms is limited to 10 per network per 10 minutes and joining to 40 (generous enough for a classroom behind one IP; Redis counter, `LIMITS` in `src/room.js`). A tab with no input for 20 minutes stops polling until the player taps Resume. This does not stop a determined flood of well-formed requests: for that turn on a rate-limit rule in the Vercel Firewall (project, Firewall, add a rule for path `/api/room`).

### Deploying the online mode on Vercel (one-time, about 5 minutes)

The page alone (static) works without any of this; only rooms need Redis.

1. In the Vercel dashboard open the project, then **Storage** (or **Marketplace**) and add **Upstash for Redis** (free plan). Create the database in a region close to your players and **connect it to this project** (all environments).
2. Connecting it adds environment variables to the project automatically (`KV_REST_API_URL` and `KV_REST_API_TOKEN`, or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`). `src/store.js` accepts either pair. Do not copy these values into the repository.
3. **Redeploy** (Deployments, latest, Redeploy) so the function sees the variables. Open the site, press *Create room*; if it says online play is not set up, the variables are missing.
4. Free-tier budget: a poll costs 1 Redis command (a few more when a timeout or presence update writes). Six players polling every 1.5 s is about 240 commands per minute, roughly 15,000 per hour of play, so a 500,000-command monthly allowance (check the current Upstash free plan) covers on the order of 30 hours of six-player games. Lengthen the poll interval in `demo/template.html` (`poll()`) if you need more.

Local test without Redis: `npm run build:demo && npm run serve` (in-memory store, http://localhost:3000). Several browser windows from the same machine can play together if you use a private window per player (the seat token lives in `localStorage`).
