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
| `docs/RESULTS.md` | Findings log, newest first |

## Commands
```
npm test                    # balance regression suite (N=20000 games per check; N=50000 npm test for tighter)
npm run report              # three-class report incl. class fingerprints
npm run report:two-class    # poor/rich-only report
npm run tune                # re-tune three-class cash/lap/seat values
```

## Adding a test
Add a `test(...)` block to `tests/balance.test.js` (or a new `tests/*.test.js`; update the `test` script glob in `package.json`). Use `run(cfg, mode)` with modes `'3'` (one of each class), `'4'`, `'2pr'`, `'3b'`, `'4b'`. Every design target lives in the thresholds, so a failing test means a rules change moved a balance number: re-tune or change the target on purpose.

## Modelling assumptions (verify with real playtests)
- Bots play every class identically (buy if cash stays above a reserve, build offices on full sets, buy out the last tile of a set at 2x price, strike the government on Start/Judge).
- Karma and Policy decks are placeholder cards with about zero expected value. The Cheat deck holds Cheat Pass cards (one unpunished cheat action).
- No mortgages. One office per property, needs the full set. Government cannot build.
- "Challenge rate" (vigilance) is a parameter; in the digital game it depends on UI friction and human attention.

## Playable demo

`demo/index.html` is a single self-contained page (one human against 1 to 3 bots; the engine still supports several humans). It is built from the engine:

```
npm run build:demo     # inlines src/engine.js into demo/template.html -> demo/index.html
```

How it works: the game is event-sourced. Human choices are stored as a list of answers and every click re-runs the whole seeded game from the start (`replay()` in `src/engine.js`). That makes Undo free (drop the last answer) and keeps bots deterministic. Offices are hidden from other players, so claiming office rent is a bluff the payer can challenge.

Tests: `npm test` runs the balance suite (`tests/balance.test.js`) and the interactive suite (`tests/replay.test.js`).
