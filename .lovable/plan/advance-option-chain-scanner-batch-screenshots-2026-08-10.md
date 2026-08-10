# Advance Option-Chain Scanner (Batch Screenshots)

## What you'll get

A new **Scanner** tab where you upload option chain screenshots in bulk — current month and next month expiry, for as many F&O stocks as you like — and get back one ranked table of trade candidates with the setup planned in advance.

Each row shows, side by side:

- **Chain score** — OI buildup, change in OI, PCR, IV level/skew, max pain distance, current vs next-month rollover.
- **Technical score** — the existing Sheet 1 checklist read for that symbol.
- **Verdict** — Buy CALL / Buy PUT / Avoid, with strike, premium entry, target, stop, holding days and target date.

Sorting is by combined quality so the best trades sit at the top. Tap any row to open the full detail card you already have today.

## How the upload works

You answered "keep manual screenshots", so there is no live feed pulling all ~180 F&O names by itself. The scanner is built to make bulk manual input painless:

- Drop in many screenshots at once (multi-select or drag-and-drop).
- Each image is read to auto-detect the **underlying symbol and expiry**, so you don't label anything by hand.
- Images are grouped per stock: current-month chain + next-month chain read together, so the scanner can compare near vs far expiry (rollover, IV term structure) instead of judging one expiry in isolation.
- Progress is shown per image, with retry on any that fail to read.
- Results persist locally, so your scan survives a refresh and you can build it up across a session.

Realistic scope note: covering the whole ~180-name F&O universe means ~360 screenshots. The scanner handles any number, but a practical daily run is a shortlist of 15-40 names. Nothing stops you going wider.

## Honest limits

- **Technical score needs price history.** The Yahoo feed the app used is being blocked from the server, so per-symbol technicals only fill in for names you also run through the existing Screen box. For pure-screenshot rows, the chain score shows and the technical column reads "not screened". When you're ready for a real feed (broker or paid API key), the same table lights up fully with no rework.
- Screenshots are a snapshot, so scores are as fresh as the image.
- Buy-only output stays enforced — long CALL or long PUT, never selling.

## Technical outline

- `src/lib/options.functions.ts`: add `analyzeChainBatch` — accepts one image, returns detected symbol, expiry, spot, and full chain metrics (PCR, max pain, top OI strikes, ATM IV, change in OI bias) plus a normalised 0-100 chain score. Client fans out one call per image with limited concurrency and per-image error isolation.
- New `src/lib/chain-scoring.ts`: pure functions that merge near/far expiry metrics into a single chain score, combine it with the existing Sheet 1 auto-check score into a combined rank, and derive the buy-only strike/entry/target/stop from the selected R:R.
- New `src/components/ChainScanner.tsx`: dropzone, per-file progress, grouped-by-symbol result table (responsive: table on desktop, stacked cards on mobile), sortable columns, row expansion reusing the existing option idea card.
- `src/routes/index.tsx`: add the Scanner tab, feed it the current R:R and timeframe selections, and let a scanned row hand its symbol to the existing Screen flow to fill the technical column.
- Scan results kept in localStorage, keyed by trading date.
