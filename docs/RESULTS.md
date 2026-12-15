# Results log (newest first)

## Round 3: rent-only tax, round numbers, middle vs rich
- Rent-only tax drops the government holder's edge to about +5 pts (3p +4.9, 4p +4.7), from about +6 with half-rate purchase tax and +9 with full purchase tax.
- Three-class tune (poor lap fixed at $300, poor pays Income Tax tiles): start 650/1200/1250, lap 300/180/170, seat bonus $60. Win rates 3p 34.2/34.3/31.5, 4p 23.5/26.3/25.3 (retuned after the bankruptcy-transfer, policy-deck and police-corner fixes; before them the poor start was 700).
- Poor/rich-only tune: start 700/1250, lap 300/170, seat $50. Win rates 2p 51.3/48.7, 3p 34.4/32.2, 4p 24.7/25.3.
- Middle and rich are nearly identical under rent-only tax (6.6 vs 6.4 properties, 1.3 offices each, about $835 rent income each; tax paid $26 vs $61 per game).
- Money perks (rich office -30%, $100 strike bribe, middle -10% price, cheaper buyouts) barely change class behaviour because bots play every class the same way. Distinct strategies need class-specific actions, which only playtests can validate.

## Round 2: your changes
- Poor lap bonus $300, purchase tax halved, poor pays income-tax tiles, one office per property (3x old per-office cost, rent x18), Cheat tile replaced by Karma at index 27, Cheat Pass deck, false accusation $100.
- Tuned (30 rounds): start 700/1200/1250, lap 300/175/175, seat $80. Win rates 3p 35.6/31.9/32.5, 4p 25.2/24.8/25.0.
- Game length matters: poor wins 13.6% at 12 rounds, 26% at 20, 40.5% at 40 (lap bonus compounds). A 15-round game balances on cash alone (poor start about $910) but the government seat is vacant about 60% of the time and its holder gains about +12.7 pts.

## Round 1: baseline
- Government edge is driven almost entirely by tax revenue; purchase tax is the dominant lever. Control run with zero tax and no policy gave lift +1.3 (measurement valid).
- Policy dominance (forced every term): Tax Hike +14, Wealth Levy +13. Tax Hike removed, Wealth Levy cut to $75.
- Seat order: seat 1 wins about 38% vs 29% for seat 3 (3p) without compensation; later-seat cash bonus fixes it.
- Cheating: player break-even at a 33% catch rate (EV = d*(1-3c)), government at 20% (EV = d*(1-5c), plus a strike). Simulation matches (about 31%).
- Government seat is vacant about 50% of rounds under the Start-only rule (landing on one tile, about 7% per round with 3 players).

## Rule fixes after play-testing (2026-12-13)
- Bankruptcy to a player now transfers cash and properties to the creditor (offices are sold at half price first). A debtor who can cover the debt by selling to the bank still does so and survives.
- The Policy deck holds only named laws that move money; movement cards stay in the Karma deck.
- (Superseded) The police corner no longer sends anyone to prison; see "Policy rework and prison" below.
- Poor/rich-only package retuned to start 650/1250, lap 300/170, seat bonus $70.

## Policy rework (2026-12-13)
- At most two policies are in force at once. A new government draws three policy cards and keeps one (the other two return to the deck). The Policy tile draws one card that takes effect at once. With two in force, the drawer chooses which one to replace. Wealth Levy and Bailout are instant and take no slot. Policies stay in force when the government changes; an empty seat still draws one random caretaker policy.
- Tile 30 sends the player to the Prison corner again (tile 10); landing on Prison itself is a visit.
- Win rates after the rework: three-class 3p 33.8/34.3/31.9, 4p 23.9/25.9/25.1 (config unchanged: poor 650/1200/1250, lap 300/180/170, seat $60). Poor/rich-only: 2p 49.9/50.1, 3p 33.8/..., 4p 24.3/... with poor start 650. Government lift 3.5 to 3.9 pts.

## Policy rework and prison (demo redesign)
- Up to 2 policies in force; a new government draws 3 and keeps 1; the Policy tile draws 1 with immediate effect; replace choice goes to the drawer.
- Tile 30 (Go to Prison) sends the player to the Prison corner (tile 10); landing on tile 10 by choice of dice is only a visit.
- Demo redesigned to match the supplied board image; properties carry state outlines and generic brand emblems.

## Two classes only (poor and rich)
- The middle class was removed: it played almost identically to rich (see Round 3). Rich now needs 3 strikes to lose the government seat (poor still 2).
- Config: poor start 650, rich 1250; lap 300 / 170; seat bonus $70 per seat; rent tax poor $0, rich $20. No retune was needed.
- Win rates (N=20000, seed 4200000): 2p 51.1/48.9 (poor/rich), 3p 34.0/32.6, 4p 24.6/25.4. Government lift 3.1 to 3.7 pts. Early end 4.7 to 6.4%.
