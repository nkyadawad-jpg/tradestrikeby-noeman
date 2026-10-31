- [x] Add RSI + Bollinger Band + EMA Scanner module (tab rbb): pure engine src/lib/rbb-scan.ts, Fyers server fn src/lib/rbb.functions.ts, UI src/components/RbbScanner.tsx with All/Bullish/Bearish/Custom/Presets/History tabs, per-condition timeframes, AND/OR groups, FULL/PARTIAL/TRIGGERED/WATCHLIST statuses, device-stored presets and scan history. 8 engine tests pass; tab verified in browser, no errors. Live Fyers scan verification pending login.
# Roadmap
- [x] Build independent Market Intelligence & Insights A–H terminal with official-source adapters, Fyers quotes/charts/derivatives, rankings, interpretation, private history, open-page alerts and AI. Missing licensed datasets, index weights, IV and financial metrics are explicitly disclosed.
- [x] Verify 11 integrity tests, actual institutional/participant/calendar/indices sources, real AI interpretation, eight-section navigation, device-alert persistence and White/Dark narrow display without page errors. Latest automated build OK.
- [ ] Verify connected Fyers quotes, completed charts, derivatives and account-private history/AI readback — blocked by missing active Fyers session. No claim of live broker acceptance.
- [ ] Enable full international/GIFT/benchmark, IV/Greeks, official free-float contribution and financial-metric coverage — blocked by missing permitted feeds/verified source mappings. Current display identifies these as unavailable.
- [ ] Verify scheduled official exchange archive writes — authenticated callback and weekday 9 pm IST schedule configured; unauthorized POST returns 401 and public empty archive reads in the UI, but execution waits on publishing the callback. This daily archive is not a streaming or background-alert service.
- [x] Repair Ask Analyst lookup using Fyers NSE/BSE directories, preserve recent candles across pre-listing gaps, resolve actual futures and disclose derivatives availability. SWIGGY NSE/BSE and BSE-code lookup verified in browser; 23 report/lookup/OI tests pass; build OK.
- [ ] Verify SWIGGY live report, futures/options OI and downloaded report — blocked by missing active Fyers login; real SWIGGY analysis attempted and returned the connection requirement.
- [x] Restrict current divergence findings to the last five completed bars per timeframe; 27 tests pass, preview scope verified, saved history preserved. Live Fyers validation remains blocked by login as noted below.
- [x] Add independent Divergence Scanner: seven comparisons, fixed Weekly/Daily/4H, causal evidence, persistent history, focused results and diagnostics.
- [x] Verify 22 divergence rule tests plus 49 existing scanner tests; preview controls, exact chart anchors, Sticky Notes and persistent history deletion checked using isolated controlled fixtures. Real RELIANCE scan attempted and correctly reports missing Fyers login; no synthetic signals seeded into the app.
- [ ] Verify Divergence Scanner against real Fyers candles, quotes and returned evidence — blocked by missing active Fyers session.
- [x] Replace Radar with Flexible V2 independent detectors, configurable eligibility, causal lifecycle, Fyers data validation, option-premium scanning and per-instrument diagnostics. Remove obsolete V1 engine and tests; earlier browser history retained separately.
- [x] Verify Radar V2 detector/risk/data-integrity tests and actual preview controls; actual RELIANCE scan attempted: 1 requested, 0 loaded/evaluated, 0 candidates, every detector count 0; Fyers session absent. Settings persist; diagnostics and narrow layout verified without page errors.
- [ ] Radar V2 real-market acceptance, option-chart/history/poster readback and out-of-sample calibration — blocked by missing active Fyers session. Elliott context and automatic threshold calibration remain explicitly unavailable; historical validation is descriptive, not a strategy backtest.
- [x] Add HH:HL 1:6 TP under Option Breakouts, preserving A/B; completed-candle pivots, Fibonacci charts, independently priced ATM/ITM Call plans, filters, Excel/poster/sticky exports, private Fyers-account history, stage events, underlying-only historical validation and uploaded reference image.
- [x] Nine HH:HL rule tests pass; browser verified navigation, 15M selection, reference image load and missing-Fyers feedback without runtime errors.
- [ ] Verify HH:HL live scan, contract premiums/lot size, private history readback/deletion and real-result poster exports — blocked by missing active Fyers session. Between-scan monitoring and comprehensive outcome alerts are not yet implemented; current alerts/history record scan-time stage changes only.
- [x] Add PTI postcard pattern/timeframe/price annotations and matched divergence/RSI/stochastic evidence without changing scan rules.
- [x] Six evidence tests pass; synthetic scan-generated rectangle and divergence postcards verified, White/Dark JPEG and A4 PDF downloads successful, narrow chart fit checked without overflow.
- [ ] Verify PTI evidence against a real market scan — blocked by missing active Fyers login in preview.
- [x] Add Elliott Wave study under Chart pattern sheet with annotated bullish/bearish cycles, impulse/correction rules, Fibonacci anchors, interactive Wave 3/5/C targets, worked risk plans and beginner checklists. Eight educational calculation tests pass; all diagram controls, calculator examples and missing-input handling verified in browser; White/Dark and narrow layouts checked, no page errors or page overflow; build OK.
- [x] Add Chart pattern sheet immediately after Home with 26 annotated pattern examples, Fibonacci, volume and breadth study.
- [x] Verify all 26 pattern selections, directional levels and Fibonacci calculations (three tests), stage controls, and White/Dark display on wide and narrow screens; corrected duplicate selections, narrow selector clipping and Fibonacci label spacing. No browser errors; build OK.
- [x] Remove only Chain Scanner and Double Screen from the application.
- [x] Add whole-application White/Dark themes and a market-graphics welcome page with disclaimer and Noeman Y creator/founder credit.
- [x] Verify all 12 remaining modules open, theme switching persists across reload, welcome action works, and no browser/build errors occur.

- [x] Add independent RSI Zone Two settings, completed-candle detection, optional monthly filter, results and poster/Excel fields; seven rule tests pass, both categories and retained settings verified on desktop/narrow screens. Live Fyers result/export testing requires a connected session.

- [x] Highlight Ask Analyst call/put buildup leaders and available OI support/resistance inside the PDF capture area; 12 tests pass and sample White/Dark/narrow-screen highlights verified.

- [x] Add bottom-only checklist explanations to all 13 active modules, including EMA Squeeze and Elliott Daily; checked every tab, narrow-screen text fit, and clean page/build results.

- [x] Carry structured Elliott Wave points, retracement, trigger, and rules into each result.
- [x] Add beginner-friendly guidance and explicit confirmation/invalidation states.
- [x] Annotate the chart and downloadable/exported result.
- [x] Validate bullish, bearish, invalid, and confirmation cases.
- [x] Verify the High-Probability screen and project build.
- [x] Include Elliott candles, pivots, trigger, projected path, targets, and failure path in the downloadable poster.- [x] Option C: Elliott wave daily time frame scanner (impulse, diagonal, ABC, flats, triangle) with column filters and poster
- [x] Include Elliott Daily wave points, rules, time/price probabilities, and analyst view in poster download and print.
- [x] Fit Elliott Daily printing onto one white A4 landscape page.
- [x] Add selectable white/dark poster themes for saved images and complete one-page printing.
- [x] Include complete Investing Intelligence and Momentum Hunter analysis in poster downloads and one-page printing.

- High-Prob Setups: added "All NSE listed" universe toggle (2,327 symbols via NSE_ALL) with size selector (250/500/1000/all) and dedup against F&O/Non-F&O picks.
- [x] EMA Confluence Setup module (tab ema)
- [x] Restrict RSI Positional Setups to F&O stocks and add a complete themed RSI chart poster.
- [x] TIDE/WAVE: added 15-day and 1-month momentum (returns.d15/m1) — table column, poster stats/metrics, Excel columns, why/risk notes
- [x] Replaced TIDE/WAVE with Positional Trade Intelligence (TIDE→WAVE→ENTRY→EMA, Setup Memory)
- [x] TIDE/WAVE per spec: weekly RSI trend quality (Rising/Falling/Flat), status labels (NEW/CONTINUING MOMENTUM, BREAKOUT, ACCUMULATION, OVEREXTENDED, TREND WEAKENING), status filter, market overview counts, Excel + poster fields
- [x] Elliott Wave Strike module (tab ews): Weekly→4H→1H impulse engine, memory, poster
- [x] EWS memory: decision-first grouped cards (ACT NOW / WAITING / TARGETS HIT / CLOSED), only confidence ≥80 saved, ACTIVE prioritized
- [x] Ask Analyst module (tab aa): single-stock FYERS research report, futures/OI, news via headlines + AI, memory, chat, Excel/PDF
- [x] Fix white/dark A4 poster backgrounds across exports, including Ask Analyst; visually checked all eight pages of desktop/simulated-iPhone test PDFs.
- [x] Add auditable option-strike long/short buildup rankings to Ask Analyst and its exports; ten classification/ranking tests pass (live Fyers data not verified).
- [x] ADX Setup module (tab adx): Daily+1H Wilder ADX/DI engine, states, reversal ladder, alignment/strength scores, universe 250–all, Excel/JPEG.
- [x] Early Reversal Radar module (live Fyers scan unverified)

- [x] Repair positional module opening from incompatible saved results, guard storage failures, and isolate scanner errors from the whole page. Original crash reproduced then verified recovered; 24 tests pass; all RSI categories and other scanner navigation checked. Real PTI/RSI scan attempts return missing-Fyers connection; live-market result verification remains blocked by unavailable Fyers session.
