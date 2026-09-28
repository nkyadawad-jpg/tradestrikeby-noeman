# Elliott Wave Guided Output

## Goal
Make each Elliott Wave result understandable to a beginner by showing the detected wave path, the evidence for the count, and the exact condition for a possible Wave 3 entry. Keep all calculations based on completed FYERS candles.

## Changes
- Extend every Elliott result with structured wave points: **Point 0 / Wave 1 start**, **Point 1 / Wave 1 completion**, and **Point 2 / Wave 2 completion**, including prices and completed-candle times.
- Show Wave 1 movement, Wave 2 retracement percentage, the accepted Fibonacci zone, and whether Elliott invalidation rules passed.
- Distinguish clearly between:
  - **Wave 2 forming** — observation only, no entry.
  - **Early Wave 3 confirmation** — completed candle closes beyond the internal Wave 2 reversal level.
  - **Classic Wave 3 confirmation** — completed candle closes beyond Point 1.
  - **Invalid / late** — Point 0 broken, stop broken, stale, or too extended.
- Add an Elliott guide above the chart with a numbered 0 → 1 → 2 → 3 sequence, plain-language explanation, current stage, exact trigger/entry condition, protective stop, targets, and invalidation.
- Annotate the price chart at the detected pivot candles with **0**, **1**, and **2**, connect the wave path, and label the Wave 3 trigger and projected targets.
- Include the structured Elliott explanation in spreadsheet exports and the downloadable trade-plan poster.
- Preserve chart-pattern behavior and all other scanners.

## Accuracy and Safety
- Validate the impulse direction, minimum Wave 1 size, Wave 2 Fibonacci retracement, and the rule that Wave 2 cannot cross Point 0.
- Use only confirmed pivots and completed candles; never use future candles to establish a pivot.
- Present the result as a rules-based probable wave count, not a guaranteed forecast. Elliott Wave interpretation cannot truthfully be guaranteed 100%; invalidation and confirmation states will remain explicit.

## Verification
- Add focused tests for bullish and bearish 0–1–2 structures, invalid Wave 2 counts, and confirmation timing.
- Verify the detail panel and annotated chart at desktop and mobile sizes.
- Confirm the project builds without errors.
