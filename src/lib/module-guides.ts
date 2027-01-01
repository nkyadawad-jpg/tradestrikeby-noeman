import type { ModuleExplanationContent } from "@/components/ModuleExplanation";

const researchNote = "Research only — no orders are placed. A score measures how well the setup matches the rules, not the probability of profit. Confirm the data time, entry condition and invalidation before making a decision; no module guarantees returns.";
const fyersNote = `${researchNote} These scans need a valid Fyers session and sufficient candle history. Live prices can differ from the completed candle used for a signal; unavailable data or no qualifying setup may produce no results.`;

function guide(title: string, purpose: string[], inputs: string[], checks: string[], outputs: string[], note = fyersNote): ModuleExplanationContent {
  return { title, sections: [
    { title: "What this module does", items: purpose },
    { title: "Inputs and data", items: inputs },
    { title: "How the checks work", items: checks },
    { title: "What the result means", items: outputs },
  ], note };
}

export const MODULE_GUIDES: Record<string, ModuleExplanationContent> = {
  div: guide("Divergence Scanner", [
    "Discovers instruments, timeframes and exact paired measurements moving in opposite directions; independent of every other scanner.",
    "Automatically checks Weekly, Daily and 4H separately on every manual scan. No simultaneous three-timeframe match is required.",
  ], [
    "Fyers candles and separately fetched latest quotes; maintained Top 250/500/1,000 universe, F&O stocks, supported indices or a custom watchlist. These lists are not live market-cap rankings.",
    "BSE equities require an explicit supported Fyers symbol such as BSE:500325-EQ in the custom watchlist. No BSE-wide equity list is assumed.",
    "RSI 14, Stochastic 14/3/3 (%K default, %D optional), MACD 12/26/9 (histogram default, line optional). Missing values never become zero signals.",
  ], [
    "Latest two strict price pivots use three candles on either side. Compared readings are taken at the same exact price-pivot candles, never unrelated oscillator extrema.",
    "Minimum separation 5 / maximum 60 candles; the second swing must be within the latest 5 completed bars of its own timeframe, including the latest bar. Older divergences are excluded from current findings, not used as fallback; saved history remains available. Minimum differences: price 0.1%, RSI/Stochastic 1 point, MACD 0.02% of the reference price. Magnitude is threshold-normalized evidence strength, not probability.",
    "Confirmed pivots require completed right-side candles. Developing findings use rolling unconfirmed swings from completed candles only and may disappear.",
    "Weekly buckets are IST Monday-based and exclude the unfinished week; 4H buckets start 09:15 IST, with the final shorter session bucket. Incomplete hourly buckets are omitted and diagnosed. At least 60 candles per timeframe are required.",
    "Regular and hidden are calculated separately. Price-based comparisons use price as reference. Oscillator pairs use the canonical first oscillator (RSI for RSI/MACD); reverse labels share the same event and direction.",
  ], [
    "Open each finding for price candles, exact compared indicator lines, matched swing values, timestamps and an explanation of the rule.",
    "View-only timeframe/comparison/direction/type/status/instrument/magnitude filters narrow results without changing the scan. Summary totals deduplicate reverse RSI/MACD labels.",
    "Original on-device discovery time and evidence are retained. Provisional confirmation or disappearance adds an observation instead of rewriting history. History charts and Excel/JPEG/Sticky Notes are snapshots, not continuously updated feeds.",
    "Diagnostics distinguish truly empty evaluated timeframes from insufficient, stale or failed data. Freshness uses weekday sessions; exchange holidays can require manual review. Scans are manual, not a background monitoring service.",
  ]),
  notes: guide("Sticky Notes", [
    "Gives you a personal board of colourful notes for ideas, rules and levels to watch.",
    "Keeps poster cards you save from any module as reference notes.",
  ], [
    "Your own typed title and text.",
    "“Save to sticky notes” on any poster card copies its module, stock, direction, score, price, entry, stop, targets and fail condition.",
  ], [
    "Notes are saved on this device and stay until you delete each one yourself.",
    "Pin moves a note to the top; search finds notes by text, stock or module; filters split your notes from poster notes.",
    "Delete asks for a tick confirmation so nothing is removed by accident.",
  ], [
    "Each poster note shows exactly which module it came from and when it was saved.",
    "Poster levels are a snapshot at save time — they do not update with live prices.",
  ], "Notes live in this browser only; clearing browser data or switching devices will not carry them over."),
  smm: guide("Double Screen", [
    "Combines a larger-timeframe trend (Tide) with a shorter-timeframe momentum signal (Wave), then checks supporting technical evidence.",
    "The checklist can be filled from the stock analysis or adjusted manually; the verdict reflects the boxes currently selected.",
  ], [
    "Enter a symbol and choose Positional or Intraday, the chart timeframe, Tide MACD timeframe, Wave oscillator timeframe and risk:reward.",
    "This screen currently requests Yahoo Finance candle/quote data, not the Fyers feed used by the newer scanners.",
  ], [
    "Tide reads MACD direction; Wave reads stochastic momentum. Supporting checks include candle patterns, volume, EMA crossovers/structure, RSI, divergences, chart patterns and Fibonacci retracement.",
    "Buy and sell checks have weights. Their net balance and Tide/Wave agreement produce the signal and Bull/Bear Hat; a suggested plan uses price structure and risk distance.",
  ], [
    "Shows the selected checks, buy/sell scores, directional verdict and, when analysis is available, suggested entry, stop and target.",
    "Changing a checkbox changes the assessment, not the market data. A neutral result means there is no clear agreement under these checks.",
  ], `${researchNote} Yahoo Finance may rate-limit or delay data. This is a weighted checklist, not a verified historical win-rate model.`),

  papa: guide("Price Sheet", [
    "A reference sheet of 15 price-action setups, rather than an automatic scanner or a Trade Log.",
    "Covers double tops/bottoms, soldiers/crows, counter attacks, sandwich patterns, rounding formations, genuine/fake breaks and gaps.",
  ], [
    "Uses the predefined setup descriptions displayed on this page; no separate live-data request is made by the sheet.",
    "Select a setup card to choose its label for the trade context. The selection alone does not prove the pattern is present.",
  ], [
    "Each setup lists what to observe, the trigger, supporting evidence, a stop-loss rule and a target rule.",
    "Compare these conditions with the actual chart: support/resistance, follow-through, candle shape and any listed volume or divergence evidence.",
  ], [
    "Bullish, bearish or neutral labels indicate the reference setup's bias, not a fresh buy or sell signal.",
    "Stops and targets are descriptive rules here; verify exact prices on the chart rather than treating the reference text as a computed trade plan.",
  ], researchNote),

  scanner: guide("Chain Scanner", [
    "Compares option-chain positioning across stocks and expiries, then ranks candidates with any available technical score.",
    "Produces buy-call or buy-put research plans from the supplied option-chain snapshots.",
  ], [
    "Upload option-chain screenshots or CSV files. The source is your uploaded snapshot, not a continuously refreshed live chain.",
    "Uses available spot, strikes, premiums, open interest (OI), OI changes, implied volatility (IV), expiry and lot-size fields. Technical scores come from stocks already screened in Double Screen.",
  ], [
    "Reads the chain, groups a stock's nearer/further expiries, and evaluates put/call ratio (PCR), OI positioning, max pain and ATM volatility where available.",
    "Separates the chain score from the technical score and combines the available evidence for ranking; uses the selected risk:reward for the option plan.",
  ], [
    "Shows direction, ranking reasons, expiry comparisons and warnings, with strike, premium entry, stop, target and holding estimate when enough data exists.",
    "Not screened means no technical score is available. Missing values and image-reading warnings need review before relying on a plan.",
  ], `${researchNote} Screenshots can be misread or stale. Option premium targets and timing are estimates, not guaranteed outcomes; check the original chain.`),

  obo: guide("Option Breakouts", [
    "Looks for resistance breakouts on a call or put contract's own premium chart — not just a breakout in the underlying stock.",
    "A rising CE premium supports a call idea; a rising PE premium supports a put idea. Both are analysed as option-premium strength.",
  ], [
    "Uses Fyers F&O option chains, the nearest available expiry, selected near-ATM/ITM/OTM contracts, option candles and liquidity data.",
    "The main trigger is on 15-minute candles with 1-hour context. Choose Early/Confirmed mode, universe and the displayed RSI, volume, freshness, spread and technical filters.",
  ], [
    "Confirmed swing highs define range resistance or a descending trendline. The engine checks the premium's break, RSI, volume expansion, 1-hour structure and distance from the trigger.",
    "Scores structure, confirmation and freshness with liquidity/spread checks. Default premium RSI confirmation is 60 for both calls and puts; optional EMA and Bollinger checks further narrow results.",
  ], [
    "Shows contract/strike/expiry, stage, score, breakout level, invalidation, target when available and the reasons behind the setup.",
    "Early or Developing is not the same as confirmed. The scan summary separates contracts checked, non-qualifying contracts and data failures; zero setups can be a valid result.",
  ]),

  mh: guide("Momentum Hunter", [
    "Finds stocks preparing for a move, breaking out, retesting or continuing an existing move in either direction.",
    "Next Move Radar is a conditional watchlist of approaching setups, not a promise that a breakout will occur.",
  ], [
    "Uses Fyers completed stock candles and NIFTY comparison data. Intraday combines 15-minute and 1-hour analysis; Positional combines Daily and Weekly.",
    "Choose the universe, style/preset, category, direction, minimum score and any displayed filters.",
  ], [
    "Evaluates EMA 20/50/200, RSI 14, ATR and ATR%, Bollinger width, relative volume, range breaks, candle strength and higher-timeframe agreement.",
    "Compares strength with NIFTY where available and scores the evidence. Compression and proximity to a range boundary help identify pre-breakout candidates.",
  ], [
    "Shows stage/category, quality score, why it qualifies, trigger, stop/invalidation, three targets and risk:reward.",
    "The detail view and poster explain supporting evidence and risks; list exports preserve the scan information. A high score does not remove false-breakout risk.",
  ]),

  ii: guide("Positional Trade Intelligence (TIDE)", [
    "Connects the larger trend to the shorter momentum cycle and a specific entry: TIDE → WAVE → ENTRY → EMA → trade context.",
    "Separates confirmed opportunities from developing, waiting, conflicting or invalidated setups.",
  ], [
    "Fyers Weekly MACD 12/26/9 sets TIDE; Daily stochastic 14/3/3 and RSI 14 set WAVE; 4-hour structure sets ENTRY with a 1-hour fallback.",
    "Choose 250, 500 or 1,000 stocks, then direction, score, action, TIDE/EMA state, entry type and F&O/Non-F&O filters. Settings expose scoring weights and squeeze/volume thresholds.",
  ], [
    "Classifies weekly MACD strength/turns and daily momentum. Stochastic at least 70 is bullish and at most 30 bearish; RSI provides additional agreement or conflict.",
    "Tests structural breakouts/retests, support/resistance reversals, EMA 5/13/26 squeeze/cross/expansion, candle quality, volume, divergences and chart patterns.",
  ], [
    "Returns direction, conviction, action, entry zone, invalidation, targets, risk:reward and an auditable score breakdown. Conflicting timeframes are explicitly flagged.",
    "Setup Memory stores qualifying 80+ setups on this device, with editable lifecycle and deletion. Update outcomes reads subsequent prices; its track record describes stored setups, not an independent backtest.",
  ]),

  ews: guide("Elliott Wave Strike", [
    "Finds rules-based bullish/bearish impulse opportunities in Wave 1, Wave 3 or Wave 5 and aligns three timeframes.",
    "Avoids forcing an impulse count onto an unclear or corrective price shape.",
  ], [
    "Uses Fyers completed Weekly → 4-hour → 1-hour candles, volatility-sized swing pivots and Fibonacci measurements.",
    "Choose universe size and filter by direction, wave, timeframe, stage, F&O status, confidence and symbol.",
  ], [
    "Checks the relevant Elliott structure, retracement/extension rules, confirmation trigger and invalidation. Higher-timeframe opposition becomes a conflict rather than automatic permission to enter.",
    "Wave progress measures travelled price distance against a reference target: Wave 3 uses 1.618× Wave 1, Wave 5 uses 1× Wave 1, and Wave 1 uses recovery of the preceding fall.",
  ], [
    "Shows wave/count, maturity, completion estimate per timeframe, alignment, confidence, entry zone, stop, targets, alternate count and the level that breaks the view.",
    "Memory prioritises active setups in ACT NOW, then WAITING, TARGETS HIT and CLOSED; qualifying tradeable 80+ confidence setups are saved on this device and can be deleted.",
  ], `${fyersNote} Wave completion is distance towards a reference, not elapsed time or certainty that the wave has ended. Confidence is count quality, not a measured chance of profit.`),

  aa: guide("Ask Analyst", [
    "Builds a single-stock research report combining price structure, technicals, derivatives positioning, market comparison and recent headlines.",
    "Offers conditional bullish and bearish scenarios, plus follow-up questions grounded in that report.",
  ], [
    "Search company name, NSE symbol or BSE code and select the exchange-specific Fyers instrument. The F&O selector uses the shared maintained stock list, not an assumed count of 250. Uses Fyers quotes, completed Daily/Weekly candles and available derivatives data.",
    "Recent Google News headlines supply the news review. AI summarises those headlines and the report; it is not a separate official company-announcement feed.",
  ], [
    "Reads trends, support/resistance, EMA/RSI/MACD/stochastic, volume/volatility, relative strength, futures premium/OI change, option PCR and highest-OI walls. Futures are resolved from actual unexpired Fyers contracts; missing quotes or chains never relabel a stock as Non-F&O. At least 60 daily and 20 weekly candles are required; pre-listing history gaps do not discard available recent candles.",
    "Option long buildup means premium rises with OI; short buildup means premium falls with rising OI. Highest long/short strikes are ranked by OI additions among fetched strikes, using matched daily changes and no invented missing values.",
  ], [
    "Shows regime, bias, technical score, confidence, risk, conflicts, news, key levels, bullish/bearish triggers/targets/invalidation and tradeability.",
    "Device memory compares recent analysis snapshots. Excel and White/Dark A4 PDF include the report; option buildup describes premium positioning, not guaranteed stock direction.",
  ], `${fyersNote} Sector context currently compares with NIFTY, not a separate sector index. Options leaders cover fetched near-ATM strikes, not the entire exchange chain. News can be unavailable.`),

  hp: guide("High-Prob Setups", [
    "Screens for chart-pattern and Elliott setups, then ranks them by confirmation, technical agreement and risk:reward.",
    "A — Chart patterns focuses on geometric price structures; B — Elliott waves focuses on measured wave pivots and continuation triggers.",
  ], [
    "Uses Fyers completed candles across relevant 5-minute, 15-minute, 1-hour, 4-hour, Daily and Weekly views. Choose Intraday, Swing, Positional or All styles.",
    "Choose Indices, F&O, Non-F&O or All NSE listed with size controls; set minimum risk:reward and optional direction, EMA 20/50/200, RSI, Bollinger, score and quality filters.",
  ], [
    "Detects price formations and Wave 3/5 opportunities using confirmed pivots, retracement rules, breakout/early triggers and protective invalidation.",
    "Evaluates freshness, entry distance, higher-timeframe context and reward room. Quality labels distinguish high confluence, confirmed, developing, watchlist and rejected candidates.",
  ], [
    "Shows ranked setups with timeframe, direction, score, entry, stop, three targets, risk:reward, reasons and conditional guidance. Posters annotate relevant Elliott points and planning paths.",
    "Rejected or filtered-out setups are not actionable under the chosen rules. Enlarging the universe takes longer and does not guarantee more valid signals.",
  ]),

  ema: guide("EMA Confluence", [
    "Finds bullish/bearish opportunities where fast EMA momentum agrees with broader EMA structure and supporting technical evidence.",
    "The EMA Squeeze subcategory separately searches compressed EMA 5/13/26 ribbons with Bollinger contraction and breakout confirmation.",
  ], [
    "Confluence uses Fyers Weekly, Daily or 1-hour candles, selected Indices/F&O/Non-F&O universes, direction, minimum score and symbol filters.",
    "EMA Squeeze supports 5-minute, 15-minute, 1-hour, 4-hour, Daily and Weekly views, with 250/500/1,000-stock scans and F&O/Non-F&O filtering.",
  ], [
    "Confluence checks EMA 5/13/26 momentum, EMA 20/50/200 structure, fresh crossovers, retests, RSI/MACD and divergence, confirming candles, volume and higher-timeframe direction.",
    "Weekly + Daily confluence checks weekly EMA 50/200 testing or a completed bounce, together with daily EMA 20 testing/bounce or daily EMA 5/13/26 alignment.",
    "Squeeze checks several candles of tight EMA spread plus narrow Bollinger width relative to recent history; a completed close outside the band distinguishes confirmed breakout from an about-to-break watch.",
  ], [
    "Confluence returns Strong/Good/Watch, score, checks, entry, stop and 2R/3R targets. Live Fyers price is separate from the completed signal close.",
    "Squeeze returns direction/lean, status, squeeze duration, Bollinger measures, trigger, stop and targets. Compression alone cannot establish which direction will break.",
  ]),

  isi: guide("IndexStrike Intraday", [
    "Builds intraday Buy Call/Buy Put research plans for exactly four indices: NIFTY 50, SENSEX, NIFTY MIDCAP SELECT and NIFTY NEXT 50.",
    "The 15-minute chart gives direction; the 5-minute chart supplies the entry trigger.",
  ], [
    "Uses existing Fyers quotes and completed intraday candles, previous-day levels and available nearest-expiry option chains.",
    "Select the index and refresh the analysis; the module also refreshes periodically. It does not scan individual stocks or BANKNIFTY.",
  ], [
    "Checks EMA 5/13/26 and 20/50 structure, retests/crosses, RSI/MACD and divergence, opening range, previous-day high/low, candle strength and VWAP/volume where usable.",
    "Combines direction, trigger and available reward room. Index volume is not supplied like stock volume, so the scoring adjusts for unavailable volume evidence.",
  ], [
    "Shows grade/score, Watch/Developing/Triggered/Invalidated/No Trade state, underlying entry/stop and 1R/2R/3R exits where structure allows.",
    "Available ITM/ATM/OTM option ideas show premium, volume, OI and spread with liquidity labels. Underlying trigger prices are not the same as option-premium entry prices; a missing chain means no contract suggestion.",
  ]),

  fsi: guide("FNO Strike Intraday", [
    "Applies the intraday confluence approach to the available F&O stock universe rather than the four indices.",
    "Uses 15-minute direction and 5-minute triggers for bullish Buy Call and bearish Buy Put research ideas.",
  ], [
    "Uses your existing Fyers session, stock quotes, completed intraday candles and optional nearest-expiry contracts.",
    "Choose the displayed stock-count selection or all F&O stocks, enable/disable contract lookup, and filter results by direction, grade or symbol.",
  ], [
    "Scores EMA momentum/structure, RSI/MACD, divergences, VWAP, opening range, previous-day levels, volume and candle strength with direction/trigger agreement.",
    "Scans in batches; optional ITM/ATM/OTM lookups concentrate on higher-grade ideas to reduce requests. Entry/stop and reward room determine the available exit levels.",
  ], [
    "Shows live stock price, action, grade, score, state, underlying entry/stop, targets and supporting checks, plus option details where fetched.",
    "Re-run Scan to update the full list; it does not continuously refresh every stock. Each stock can be opened for its chart, poster and detailed export.",
  ]),

  adx: guide("ADX Setup", [
    "Screens stocks purely on trend strength (ADX) and direction (+DI / −DI), confirmed by price structure and volume.",
    "Separates trends starting, continuing, extreme (do not fade), exhausting, potential reversals, transition and choppy stocks.",
  ], [
    "Uses Fyers completed Daily and 1-Hour candles only, plus the latest quote for display. Universe: all 16 indices (NIFTY 50, BANK NIFTY, SENSEX, sectoral and more), the shared current F&O stock list, 500, 1,000, 2,000 or all available stocks. Index volume is not supplied, so index volume reads as normal.",
    "ADX period defaults to 14 (Wilder method) and can be changed in the advanced box.",
  ], [
    "ADX below 20 is choppy, 20–22 transition, 22–50 trending, above 50 extreme. ADX slope is read from the last four values as strongly rising to strongly falling.",
    "+DI above −DI means bullish dominance, the reverse bearish; crossovers and DI separation are supporting evidence only.",
    "Reversal ladder: ADX above 50 → ADX turns down → DI dominance weakens → opposite DI strengthens/crosses → price structure break.",
  ], [
    "Shows Daily and 1H ADX/DI, state, setup, Daily/1H alignment case, alignment score and trend strength score, with candle times.",
    "Never go against a rising ADX. A reversal stage is a watch condition, not a guaranteed turn; scores are analytical, not probabilities.",
  ]),

  ems: guide("EMA Strike — Multi-Timeframe EMA Scanner", [
    "Scans stocks and indices for price behaviour around EMA 20, 50 and 200: breakout above, breakdown below, near EMA, bullish/bearish retest, support/resistance rejection, and holding above/below.",
    "Each selected timeframe and EMA is evaluated independently; ANY/ALL EMA and timeframe logic only combine results afterwards.",
  ], [
    "Fyers candles: Daily directly; Weekly/Monthly built from daily on the IST calendar; 1H directly; 4H built from 1H in 09:15 IST session buckets.",
    "Universe: top 250/500/1,000 from the app's maintained list (F&O first, then NSE list — not a live market-cap ranking), all stocks, F&O only, indices (incl. Sensex) or a custom watchlist.",
  ], [
    "EMA is the standard exponential average seeded with a simple average; a series needs period + 12 candles before it is used.",
    "Completed-candle mode drops the forming candle. Live intrabar mode includes it and labels every result PROVISIONAL because it can change before the close.",
    "Breakouts need a close beyond EMA plus the % or ATR buffer after the previous close was on the other side. Retests require that crossing within the lookback, a touch within tolerance on the latest or previous candle, and a hold. Near EMA is proximity only.",
    "Invalid, duplicate and future candles are removed; series older than expected are marked stale (exchange holidays are not modelled).",
  ], [
    "Each row shows timeframe, EMA, EMA value, distance (% and ATR), condition, direction, relative volume, event time and status. NEW marks events not seen in earlier scans on this device.",
    "Diagnostics count requested, loaded, evaluated, insufficient-history, stale and failed instruments, plus events per condition and the reason when nothing qualifies.",
    "Monthly/Weekly EMA 200 needs many years of history and 4H EMA 200 may exceed Fyers' ~100-day hourly limit; such series are reported as insufficient rather than estimated.",
  ]),
  err: guide("Flexible Early Reversal Radar V2", [
    "Discovers candidates independently from rolling or confirmed-pivot divergence, momentum changes, structure failures, ADX/DI pressure, candle/volume rejection, extensions or short EMA reclaims.",
    "Balanced is the default. Ultra-Early or Custom Any permits a single enabled event; Balanced permits a primary event or configured weak-event combination; Selective requires a primary event plus additional evidence. No mandatory all-indicator conjunction or fixed score discovery gate.",
  ], [
    "Reuse Fyers stock/index candles or available option-premium chains; select 250/500/1,000 stocks, F&O or indices. Explicit Fyers codes permit BSE or individual supported contracts; option reversals describe premiums, not underlying direction.",
    "Detection 5m/15m/1H/4H/Daily and independent 1H/4H/Daily/Weekly context; 4H bars are anchored to 09:15 IST. Closed or Live Developing processing, configurable periods, windows, magnitude, lifetime, eligibility and evidence-stage counts. Save configuration on this device.",
  ], [
    "Enabled detectors calculate independently from shared candles. Missing volume, oscillator warm-up or context is disclosed and excluded from normalized evidence scoring, never invented or turned into negative evidence.",
    "A frozen confirmed swing level, or disclosed recent-range fallback, requires a later completed close through it for PRICE-ACTION TRIGGERED. Invalidation freezes on discovery; configured evidence and later follow-through can reach CONFIRMED, meaning local confirmation only.",
    "Early Clue/Warning, Watch, Developing, Price-Action Triggered, Confirmed, Invalidated and Expired remain distinct. Developing candles are PROVISIONAL; rescans can withdraw them while retaining original events. Closed pivots cannot be backdated before right-candle confirmation.",
  ], [
    "Show All Valid Candidates bypasses the optional ranking-score filter; search and instrument filters are separately counted. Scan Diagnostics distinguishes market non-qualification, missing/stale data, feed/calculation failures and user-filtered candidates with per-symbol reasons.",
    "V2 memory and immutable events are stored separately on this device; earlier-rule history is not mixed. Alerts occur on scan-time transitions, are de-duplicated, and are not continuous monitoring. Delete candidates individually.",
    "Scores are not calibrated trade probabilities. Elliott context is explicitly unavailable in V2. Weekday-session staleness does not contain an exchange holiday calendar; provider-supported option history and availability vary. No synthetic live opportunities or accuracy guarantees.",
  ]),

  rbb: guide("RSI + Bollinger Band + EMA Scanner", [
    "A fully customisable scanner combining Bollinger Bands (upper/middle/lower), RSI levels and 20/50/200 EMAs across Monthly, Weekly, Daily and Hourly timeframes.",
    "Every indicator, level, timeframe and condition is independently configurable; nothing is hard-coded to one strategy.",
  ], [
    "Uses Fyers completed candles only: Daily history resampled to Weekly/Monthly, plus 1-Hour candles; the latest quote is shown separately when available.",
    "Universe: all 16 indices, F&O stocks, Non-F&O stocks, or all available stocks.",
    "Each condition has its own timeframe, parameters, comparison/event, threshold, tolerance and lookback (e.g. crossed within the last 3 completed candles).",
  ], [
    "Bollinger: cross/close above or below, touch, reject, approach, return-inside, and support/resistance behaviour with a configurable tolerance — a touch alone is never treated as a reversal.",
    "RSI: above/below, crosses, support/resistance near a level (configurable tolerance), recover/lose, divergences and ranges; quick levels 70/60/50/40/30 or any custom value.",
    "EMA: price above/below, crosses, support/resistance, reclaim/reject and slope, plus optional 20/50/200 confluence combinations.",
    "Conditions are grouped and combined with AND/OR logic exactly as configured; the live summary shows the full rule before running.",
    "Optional band-distance filters: within X% of a band, squeeze or expansion — a narrow band is compression, not a confirmed breakout.",
  ], [
    "Status is transparent: FULL MATCH (all mandatory conditions pass), TRIGGERED (a configured cross/event fired on a completed candle), PARTIAL MATCH (some conditions met), WATCHLIST (developing).",
    "Each result shows actual Monthly/Weekly/Daily/Hourly RSI, band values and distances, EMA values, and which conditions passed or failed with their real readings; insufficient history is shown as INSUFFICIENT DATA, never invented.",
    "Presets (save/load/rename/duplicate/delete) and the last 50 scan runs are stored on this device only.",
  ]),

  rsi: guide("RSI Setups", [
    "A — Current Setup keeps the original rules. B — Zone Two independently searches a rise from below into RSI resistance then a daily turn down, or a fall from above into support then a daily turn up.",
    "Finds positional pullbacks where weekly RSI support/resistance agrees with a daily RSI bounce or rejection.",
    "Returns both F&O and Non-F&O stocks when they match the selected conditions.",
    "C — Swing Trade by RSI is a simple zone finder: it lists stocks whose latest completed Weekly and Daily RSI are both inside your selected bullish or bearish zones.",
  ], [
    "C inputs: separate bullish and bearish RSI weekly zone, RSI daily zone and ±1 to ±10 flexibility; the exact scanned ranges are shown under the settings.",
    "Uses Fyers completed Daily and Weekly candles and real 14-period RSI; the latest quote is shown separately when available.",
    "Choose 250, 500 or 1,000 stocks (F&O first, then Nifty 500, then other NSE), bullish/bearish custom zones, earlier-strength/weakness levels, zone width and minimum score.",
    "Zone Two has separate daily/weekly/monthly bull and bear levels. Monthly, Weekly and Daily each have their own On/Off switch (defaults: Weekly and Daily on, Monthly off) and only switched-on timeframes must match, so you can scan Monthly only, Weekly only or any mix; at least one must be on. The earlier daily high/low check needs Daily on. Monthly filtering is off by default; enabling it requires a recent approach-and-touch on completed monthly candles. Daily RSI must turn; weekly/monthly turns upgrade Watch to Confirmed.",
  ], [
    "Bullish logic looks for earlier RSI strength, a weekly pullback into support and a daily support test followed by recovery. Bearish logic mirrors this with earlier weakness and resistance rejection.",
    "Earlier reached/fell-to values describe the prior momentum move, not today's RSI. Scoring adds evidence from RSI turns/reclaims, the latest candle and price relative to recent swing levels.",
  ], [
    "Shows Strong/Watch, Confirmed/Watch signal, weekly/daily RSI, tested zone, earlier extremes, reasons and RSI/price invalidation.",
    "The White/Dark poster includes weekly RSI, daily RSI, price action and explanations. A zone touch alone is not confirmation; read the recovery/rejection status and candle date.",
    "C score ranks closeness to the zone centres only; a zone match describes RSI position and does not predict direction.",
    "Zone Two uses a weekly test within 3 completed weeks and daily test within 6 completed days; its earlier daily extreme is checked over the 30 bars preceding the test. The monthly filter uses 3 completed months and fetches longer history. Scores measure agreement, not profit probability.",
  ]),
};

export const ELLIOTT_DAILY_GUIDE = guide("Elliott Daily (subcategory C)", [
  "Analyses completed daily swings for bullish/bearish positional wave scenarios, including impulse, ending diagonal, zigzag, flat and triangle families.",
], [
  "Uses Fyers Daily candles for selected stock/index universes. Filters include direction, family, degree, score and the displayed table criteria.",
  "Minor means finer Daily swings; Intermediate uses a Daily → Weekly perspective; Primary is a Weekly → Monthly perspective. These are swing scales read from the daily engine, not separate guarantees about holding duration.",
], [
  "Checks numbered pivots, Elliott rule compliance and Fibonacci retracement/extension measurements at multiple swing sizes, with explicit invalidation.",
  "Time projections apply Fibonacci time ratios to completed wave lengths and estimate session/date windows; their displayed likelihood values are heuristic planning estimates, not backtested win probabilities.",
], [
  "Shows current/next wave, pivot prices/dates, rule checks, price targets, time windows, analyst view and conditional planning paths in results and the poster.",
  "Use the trigger and invalidation to reassess the count. A projected date, target or percentage is not a guaranteed wave completion or return.",
]);