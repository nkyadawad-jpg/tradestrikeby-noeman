# RSI Setups — C: Swing Trade by RSI

## What you get
- A third button in RSI Setups: **A — Current Setup**, **B — Zone Two**, **C — Swing Trade by RSI**. A and B stay exactly as they are.
- C is a simple zone finder. It lists stocks whose current Weekly RSI and Daily RSI are both inside the zones you set. It does not use support or rejection wording.
- Direction selector: Bullish, Bearish or Both.
- Bullish settings: Weekly RSI zone (for example 60), Daily RSI zone (for example 40), and a flexibility of ± 1 to 10 points (for example ±5 means 55–65 weekly and 35–45 daily).
- Bearish settings: their own Weekly zone, Daily zone and ± flexibility.
- The exact range being scanned (for example "Weekly 55–65 · Daily 35–45") shows under the settings, so you can see what you selected.
- Results show the stock, its F&O or Non-F&O label, price, Weekly RSI, Daily RSI, which zone matched, distance from the zone centre, RSI direction (rising, falling or flat), and the completed-candle date. Sorting puts the closest match first.
- It uses the same 250/500/1,000 stock universe, Fyers login, poster with White/Dark theme, JPEG/print, Excel export, Save to Sticky Notes and Screen Stock action as A and B.
- The guide at the bottom of the module gets a C section explaining the inputs, checks, outputs and limits: a zone match describes RSI position only and does not predict direction.

## Defaults (you can change them)
- Bullish: Weekly 60, Daily 40, ±5
- Bearish: Weekly 40, Daily 60, ±5

## Technical details
- New pure engine `src/lib/rsi-zone-swing.ts` with `detectZoneSwing(symbol, daily, now, cfg, bias)`. It uses the existing IST weekly aggregation from completed daily candles, and the RSI 14 latest values. A stock matches when |RSI − centre| ≤ flex on both timeframes. The match score comes from closeness to the zone centres, so it is a ranking and not a probability.
- `scanRsiSetups` takes `strategy: "c"` with an optional `zoneSwing` config, validated with zod. A and B keep their current code paths.
- `RsiScanner` mounts a third independent `RsiStrategy` with its own state and its own settings panel. Report snapshots carry their C settings.
- Unit tests in `rsi-zone-swing.test.ts`: in-zone and out-of-zone at the ±flex edges, bull and bear, and a forming candle that must be excluded.
