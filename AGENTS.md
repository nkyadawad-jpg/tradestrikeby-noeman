<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Elliott Wave results and posters use completed-candle pivots with auditable retracement, trigger, targets, and invalidation; future paths are labeled planning scenarios because no technical count can guarantee accuracy.
- The shared poster system offers selectable light/dark themes for JPEG and print; Elliott, Positional Trade Intelligence, Momentum Hunter, and RSI posters include their complete visible analysis and dynamically fit one A4 landscape sheet.
- RSI Positional Setups scans a 1,000-stock universe (F&O first, then Nifty 500, then other NSE) with 250/500/1,000 size choice; results labeled F&O or Non-F&O.
- Positional Trade Intelligence (tab ii) replaces TIDE/WAVE: pure engine in src/lib/pti-scan.ts, Fyers server fns in pti.functions.ts; Setup Memory is stored on-device until a database is enabled.
- Validate PTI device snapshots before rendering and keep storage writes non-fatal; shared tab-content error boundaries isolate a broken scanner without taking down module navigation or deleting saved data.
- Elliott Wave Strike: pure engine src/lib/ews-scan.ts (bear = flipped-candle bull logic), Fyers server fn src/lib/ews.functions.ts with 15-min in-memory candle cache; memory on-device until a database is enabled.
- PDF backgrounds resolve CSS colors through a browser canvas before passing RGB to jsPDF; parsing modern color-space numbers as RGB corrupts page colors.
- Ask Analyst option buildup is classified in a pure helper from matched daily premium/OI changes and ranked by OI additions within fetched strikes; missing values must not become neutral zeroes or invented leaders.
- Ask Analyst OI emphasis is derived in its presentation component from existing classified contracts, separately by side and buildup state, preserving ties and leaving the research engine unchanged.
- Ask Analyst resolves NSE/BSE equities and unexpired futures through cached Fyers symbol directories in an isolated server helper; its pure parsing/history helper preserves pre-listing gaps without hiding authentication failures, so exchange suffixes and missing derivatives cannot corrupt stock identity.
- Module methodology guides use shared typed content and a presentational checklist at the end of each module tab; keep documentation separate from scan logic so explanations cannot alter signals.
- RSI Zone Two uses an independent pure engine and separately mounted strategy state; its IST weekly/monthly aggregation includes the current period built only from completed daily candles, and report snapshots carry their own zone settings for accurate exports without changing Strategy A.
- ADX Setup: pure engine src/lib/adx-scan.ts, Fyers server fn src/lib/adx.functions.ts; uses only completed Daily + 1H candles so states stay non-repainting.
- RSI+BB+EMA Scanner: pure engine src/lib/rbb-scan.ts, Fyers server fn src/lib/rbb.functions.ts; weekly/monthly resampled from completed daily candles, hourly from 60m; presets/history in localStorage only.
- Application themes are controlled by a root context and semantic CSS variables on the document element, with on-device preference storage; this themes all modules and portals without changing analysis or independent poster themes.
- The index welcome view and module navigation are presentation-only; removed modules are not mounted, while remaining engines and shared single-stock analysis stay unchanged.
- Chart pattern sheet is a browser-safe educational atlas with typed hypothetical examples and SVG chart rendering; its Elliott subsection keeps teaching content and pure anchor calculations separate from all live scan engines so study controls cannot change trading signals.
- F&O vs Non-F&O labels in every module come only from src/lib/fno-universe.ts (synced from the Fyers NSE_FO symbol master); never hardcode a separate F&O list.

- PTI graphical evidence is an additive, browser-safe snapshot helper mirroring existing pivot windows; keep scan conditions/scores unchanged and render matched timeframe/pivot annotations inside the shared poster capture area.
- HH:HL is isolated under Option Breakouts with a pure completed-candle engine and independent option-premium risk plans; private history is service-role-only after server verification of the Fyers profile, with every query scoped to that account, so existing broker login is reused without exposing another account's history.
- Early Reversal Radar V2 separates independent pure detectors and configurable eligibility from evidence ranking; reuse Fyers only, validate session-aware candles, freeze discovery risk levels, preserve causal append-only on-device events, and isolate revised history keys so obsolete signal semantics cannot be mistaken for current results.
- EMA Strike: pure engine src/lib/ems-scan.ts (independent per timeframe/EMA/condition detectors, ANY/ALL combining applied afterwards), Fyers server fn src/lib/ems.functions.ts; kept separate from Early Reversal Radar so changes cannot alter other scanners.
- Divergence Scanner keeps pure matched-anchor detection and session aggregation separate from Fyers transport and UI; fixed timeframe scans, append-only device history and original evidence snapshots prevent changes to existing signal engines or retrospective history rewriting.
- Market Intelligence is isolated from scanners: pure integrity calculations, official-source adapters, cookie-authenticated Fyers calls and request-local AI helpers; private history and AI access state are server-only and Fyers-profile scoped, so no client-supplied identity or market figures can forge stored evidence.
- Official market-session archives are public exchange-only evidence written by an authenticated daily callback; private broker snapshots remain separate so the archive cannot disclose account data.
