# CLAUDE.md — Project Memory & Session Logging

## Core Directive

This is a persistent project. Every session builds on prior sessions.
**Before doing anything else**, read `records.txt` to recover context.
**Before ending any session**, update `records.txt` with what happened.

---

## records.txt Protocol

### File location
`records.txt` lives at the root of the project (same directory as this file).
Create it if it doesn't exist yet.

### When to write to records.txt

Write an entry at the end of **every session**, and also mid-session after any of:
- A task is completed or abandoned
- A bug is found and fixed (or identified but not yet fixed)
- A significant decision is made (rules, balance numbers, architecture, tooling)
- A command fails and you figure out why
- You discover something important about the codebase

### Entry format

```
---
DATE: YYYY-MM-DD HH:MM
SESSION SUMMARY: <one-line summary of the session>

TASKS ASSIGNED:
- <task as the user stated it>

ACTIONS TAKEN:
- <command or edit, with brief result>

DECISIONS MADE:
- <what was decided> — WHY: <reasoning behind it>

ISSUES ENCOUNTERED:
- <problem> — RESOLUTION: <how it was fixed, or UNRESOLVED if not>

OPEN ITEMS:
- <anything left incomplete or deferred>
---
```

### When to read records.txt

- At the very start of every session (before any tool use)
- When the user references something from a past session
- When about to make a decision that might conflict with a prior one

---

## Behavioral Rules

0. **The user is learning the project-building process — explain what you do as you build.** For non-trivial choices (design patterns, why code is structured a certain way, why a number was tuned), say in plain language what is happening and why. Teach as you build.
1. **Never guess at prior context** — read records.txt first, then answer.
2. **Capture the "why", not just the "what"** — if approach A was chosen over B, record why.
3. **Be honest in records.txt** — if something failed, say it failed. If a fix is a workaround, say so.
4. **Keep entries concise but complete** — someone should be able to reconstruct what happened without the conversation.
5. **Never overwrite records.txt** — always append new entries at the bottom.
6. **Flag unresolved issues clearly** — mark them UNRESOLVED so they are easy to grep for.
7. **Push every change.** Commit in small steps and push each one to `origin main`.

---

## Security and Attribution (hard rules)

- **NEVER mention Claude (or any AI tool) as a contributor, author, co-author, or anywhere in commit messages, code, docs, or records, unless it is essential for the workflow** (the name of this file is the one essential case).
- Commits use the user's identity: name `Azat Shakirov`, email `Azat-Shakirov@users.noreply.github.com`. Do not put a personal or school email in the repo or in git history.
- **Before every commit or upload anywhere outside local, CHECK that there are no keys, secrets, or sensitive info that could be exposed or exploited.** Minimum check:
  `git ls-files -o -c --exclude-standard | xargs grep -nEi "(api[_-]?key|secret|passwd|password|token|bearer|BEGIN (RSA|OPENSSH|PRIVATE)|ghp_|github_pat_|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})"`
  plus a check for `.env`, `.pem`, `.key`, credentials files, and personal emails.

---

## Project Context

**Project name:** Double Down — a Monopoly-like class board game about business, government and cheating, plus its rules engine, balance simulations and an online demo.

**Stack/tools:** Node.js (v22, CommonJS, no runtime dependencies), `node:test`. Deterministic seeded RNG (mulberry32). The demo is a single self-contained `demo/index.html` built from `src/engine.js` by a small build script (no bundler).

**Layout:**
- `src/engine.js` rules engine (board, classes, government, strikes, cheating, decks). `src/sim.js` Monte Carlo batches. `src/tune.js` balance tuner.
- `config/` tuned configs, `recommended.json`, `property_table.csv`. `tools/` generators (property table CSV/PDF). `docs/` results and printable tables.
- `tests/balance.test.js` regression suite, `tests/replay.test.js` interactive suite, `tests/rules.test.js` rule-fix tests (`npm test`, about 60 s). Vercel: `vercel.json` builds `demo/` with `node tools/build-demo.js`. `npm run report` prints the balance report.

**Game rules fixed by the user (do not change without asking):**
- Government is taken by landing on Start (Double Down); collects tax and applies one policy; cannot build offices while government. Another player landing on Start or Judge may give 1 strike. Strikes to lose the seat: poor 2, middle 3, rich 2.
- Tax applies to rent only (no purchase tax). Poor pays $0 rent tax but pays the 10% and $75 income-tax tiles; middle $10; rich $20.
- Poor lap bonus is $300. One office per property. Cheat Pass cards allow one specific cheat without punishment. False accusation: challenger pays the victim $100.
- 40-tile board, 30 rounds (or bankruptcy, whichever first). Keep all prices and rents round (170/180, never 175).
- Bankruptcy: a debt to a player that cannot be covered even by selling everything to the bank transfers cash and properties to that player (offices sold at half price first).
- Policies: at most 2 in force (`S.policies`). A new government draws 3 policy cards and keeps 1; the other 2 stay in the deck. The Policy tile draws 1 card that takes effect at once; with 2 in force the drawer picks which to replace. Instant policies (Wealth Levy, Bailout) take no slot. The deck holds only named laws that move money (no movement cards).
- Prison: tile 30 (Go to Prison, officer icon) sends the player to the Prison corner, tile 10 (handcuffs). Landing on tile 10 by one's own roll is only a visit. Prison also comes from the Karma card or three doubles. (The user wrote "tile 20" for the prison; tile 20 is the Judge corner, so tile 10 was used. One constant, `TILE_PRISON`, changes it.)
- The demo is single-player for now (one human, bots for the rest); the engine still supports several humans.
- Properties are US brands in US states: each colour set is one brand, every state used once. Each property tile shows the state outline (`src/states.json`, made by `tools/gen-states.js` from us-atlas) and an original generic emblem, not real logos.
- Demo design follows the user's board image: light grey board, black tiles, coloured name band on the outer edge, price pill on the inner edge, yellow corners, centre decks. Fonts are self-hosted in `demo/fonts/` (OFL).

**Key constraints:** balance is judged by simulation, not by feel. Target: class win rates within about 3 points of equal; government lift (win-rate gain from holding the seat) under about 6.5. Any rule or number change must keep `npm test` green or update the tests deliberately and record why.

**What NOT to do:**
- Do not re-add purchase tax (it made the government too strong; mutation check gave lift 7.5).
- Do not include `taxHike` in the policy deck (it dominated the game).
- Do not change RNG call order in the engine for bots: it breaks reproducibility of the sims and tests.
- Do not use non-round prices.
- Do not commit secrets or personal emails (see Security above).

---

## Compact Instructions

When context is compacted, preserve:
- All DECISIONS MADE entries from records.txt
- All UNRESOLVED issues
- The Project Context section above
- The most recent SESSION SUMMARY
