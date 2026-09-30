# F&O-only RSI results and complete RSI poster

## Build
- Restrict RSI Positional Setups scanning to the current NSE F&O stock universe and mark every result as F&O beside the stock name.
- Add a dedicated RSI poster inside each result, using the shared White/Dark selector, JPEG download, and single-page print controls.
- Include readable weekly RSI, daily RSI, and price-action charts with labeled RSI support/resistance levels and the tested zone.
- Include setup status, whether support/rejection is confirmed or still on watch, why it qualified, confirmation evidence, invalidation, price, score, and completed-candle timestamp.
- Keep the existing detailed result information and Screen Stock action below the poster.

## Verification
- Check the RSI screen without a Fyers login remains usable.
- Verify both poster themes render clearly and the poster capture contains all three charts and explanations.
- Confirm the project build is healthy. A real result scan still requires the daily Fyers login.

## Technical details
- Reuse the shared poster export/print system, adding an RSI-specific optional analysis section rather than creating a second export path.
- Use semantic theme colors for chart lines, labels, level bands, and text so white and dark poster modes remain legible.
