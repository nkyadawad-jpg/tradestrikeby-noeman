# Ask Analyst — Weekly Option Buyer Synopsis

Adds a new "Option Buyer Plan (2–4 day / weekly expiry)" section to every Ask Analyst report and poster, for Nifty, Sensex, Nifty IT, all indices and all F&O stocks. Buyer-only: long CALL or long PUT, never selling.

## What the synopsis shows
1. **Holding window** — 2–4 trading days, capped at the nearest expiry. If expiry is under 2 days away, it suggests the next expiry and warns about time decay.
2. **OI map** — Put wall (support), Call wall (resistance), PCR, and which side is adding OI (from the strike data already in the report).
3. **Aggressive CALL buying point** — buy when price closes above a trigger (the higher of the bullish confirm level and the nearest strike where call writing is unwinding / call wall breaks), with the suggested strike (ATM or one strike OTM), approximate premium if available, stop, and two targets (next OI walls / bull targets).
4. **Aggressive PUT buying point** — mirror logic below the put wall / bearish confirm.
5. **Preferred side** — taken from the existing report bias; the other side is shown as "only if triggered".
6. **Risk management by OI** — underlying stop level, premium stop (about 30–35% of premium, or the level where the underlying stop hits, whichever is first), exit if OI shifts (put wall moves lower for calls / call wall moves higher for puts), time stop (exit if target not reached by day 2–3 or on expiry morning), position sizing (risk per trade as a % of capital you choose, default 1–2%, lots = risk ÷ (premium stop × lot size)).
7. **No-trade conditions** — price stuck between walls, PCR neutral, conflicts in the report, or illiquid strike.
8. Clear note: levels are planning points from live OI and completed candles, not guaranteed outcomes.

## Where it appears
- New section in the on-screen report and the downloadable/print poster (fits the existing poster layout and themes).
- Included in the Excel export and Save to Sticky Notes.
- Module guide at the bottom updated to explain the synopsis.

## Technical details
- New pure helper `src/lib/aa-buyer-plan.ts` takes the existing `AaReport` (options rows, walls, PCR, bull/bear confirm/targets/invalidation, ATR, ltp) plus expiry date and returns the plan; no changes to the existing analysis engine or server data fetch beyond passing expiry date / lot size and ATM premiums already fetched in the chain.
- Rendered in `AskAnalyst.tsx` inside the poster capture area; risk-% input stored on-device.
- Tests in `src/lib/aa-buyer-plan.test.ts`: call trigger above call wall logic, put mirror, expiry < 2 days rolls to next, lot sizing math, no-trade when price is between tight walls.
- Live verification requires an active Fyers login.
