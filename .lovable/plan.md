# RSI Setups — B Zone Two: independent On/Off for every RSI timeframe

## What you get
- In B — Zone Two, each RSI check gets its own On/Off switch: **Monthly**, **Weekly**, **Daily**, and the **Daily earlier high/low** check. Today Weekly and Daily are always required and only Monthly and Earlier can be switched; after this change all four are independent.
- Only the switched-on checks are used. For example, Monthly On with Weekly and Daily Off finds stocks whose monthly RSI is testing your monthly level. You can use any combination: Weekly only, Daily + Monthly, all three, and so on.
- When a timeframe is Off, its level boxes are greyed out, and the poster, table and Excel show it as "Off — not required".
- At least one of Monthly, Weekly or Daily must be On. If you switch them all off, the Scan button is disabled with a short note.
- "Daily earlier high/low" only works when Daily is On.
- Score and Confirmed/Watch use only the switched-on timeframes, so a result is never marked down for a check you turned off.
- Defaults are the same as now (Weekly On, Daily On, Monthly Off, Earlier On), so B gives the same results until you change a switch. A and C don't change.
- The guide at the bottom of the module explains the switches.

## Technical details
- `ZoneTwoConfig` adds `weekly: boolean` and `daily: boolean`, both defaulting to true. The zod schema in `rsi.functions.ts` accepts them as optional.
- `detectZoneTwo`: each timeframe test runs only when its switch is on, and only the enabled tests have to pass. The turn for each enabled timeframe adds to the score, scaled to that set, so the range stays 60–100. Confirmed means every enabled timeframe has turned. Minimum-history checks apply only to enabled timeframes. The confirmation text, `zoneTested` and invalidation list only the enabled timeframes.
- `RsiScanner` ZoneTwoSettings adds Switch toggles. The table shows "Off" for disabled timeframe columns, and the Excel export gets "Weekly/Daily/Monthly filter" On/Off columns. The detail charts show only enabled timeframes.
- Tests in `rsi-zone-two.test.ts`: monthly-only scan, weekly-only scan, daily disabled while weekly matches, and defaults that keep the current behaviour.
