import { createServerFn } from "@tanstack/react-start";
import { getCookie, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { DIV_PAIRS, DIV_TFS, DIV_DEFAULTS, detectDivergences, divIndicators, type DivFinding, type DivTf, type DivIndicators } from "./divergence-scan";
import { prepareDivSeries } from "./divergence-data";
import { validateRadarData } from "./err-v2-data";
import type { Candle } from "./indicators";

export type DivInstrument = { symbol: string; fy: string; kind: "Index" | "F&O" | "Non-F&O" };
export type DivDiagnostic = { symbol: string; tf: DivTf; status: "Evaluated" | "Insufficient history" | "Stale data" | "Feed failure"; candles: number; findings: number; issues: string[] };
export type DivEvidence = { candles: Candle[]; indicators: { [K in keyof DivIndicators]: (number | null)[] } };
export type DivScanResult = { findings: DivFinding[]; diagnostics: DivDiagnostic[]; quotes: Record<string, { lp: number; name?: string }>; at: number; evidence: Record<string, DivEvidence> };
const instrument = z.object({ symbol: z.string().min(1).max(45), fy: z.string().regex(/^(NSE|BSE):[A-Z0-9&_.-]+-(EQ|INDEX)$/), kind: z.enum(["Index", "F&O", "Non-F&O"]) });

export const scanDivergence = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({ items: z.array(instrument).min(1).max(5), pairs: z.array(z.enum(DIV_PAIRS)).min(1), macd: z.enum(["line", "hist"]), stochastic: z.enum(["k", "d"]) }).parse(i))
  .handler(async ({ data }): Promise<DivScanResult> => {
    setResponseHeader("Cache-Control", "private, no-store");
    const f = await import("./fyers.server"), token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected — connect Fyers and log in for today's scan.");
    const at = Date.now(), findings: DivFinding[] = [], diagnostics: DivDiagnostic[] = [], evidence: Record<string, DivEvidence> = {}, quotes: DivScanResult["quotes"] = {};
    let quoteIssue = "";
    try { const q = await f.fetchQuotes(token, data.items.map(x => x.fy)); for (const it of data.items) if (q[it.fy]) quotes[it.symbol] = q[it.fy]; } catch { quoteIssue = "Latest quote unavailable; signal candle price is not a live quote"; }
    for (const it of data.items) {
      let daily: Candle[] = [], hourly: Candle[] = [], dailyError = "", hourlyError = "";
      try { daily = await f.fetchDailyLong(token, it.fy, 1080); } catch (e) { dailyError = e instanceof Error ? e.message : "Daily feed unavailable"; }
      try { hourly = await f.fetchCandles15(token, it.fy, 99, "60"); } catch (e) { hourlyError = e instanceof Error ? e.message : "Hourly feed unavailable"; }
      if (/token|auth|-16|-15|-8/i.test(dailyError + hourlyError)) throw new Error("Fyers session expired — reconnect Fyers.");
      const prepared = prepareDivSeries(daily, hourly, at);
      for (const tf of DIV_TFS) {
        const feed = tf === "4H" ? hourlyError : dailyError, chk = validateRadarData(prepared.series[tf], tf, at, 60, "closed");
        const issues = [...prepared.issues.filter(x => tf === "4H" ? /4H|Hourly/.test(x) : /Daily/.test(x)), ...chk.issues, ...(quoteIssue ? [quoteIssue] : [])];
        if (!quotes[it.symbol] && !quoteIssue) issues.push("Latest quote unavailable for this instrument");
        if (feed || chk.stale || chk.insufficient) { diagnostics.push({ symbol: it.symbol, tf, status: feed ? "Feed failure" : chk.insufficient ? "Insufficient history" : "Stale data", candles: chk.candles.length, findings: 0, issues: [...issues, ...(feed ? [feed.slice(0, 140)] : [])] }); continue; }
        const ind = divIndicators(chk.candles), found = detectDivergences(it.symbol, tf, chk.candles, data.pairs, { ...DIV_DEFAULTS, macd: data.macd, stochastic: data.stochastic }, at, ind);
        findings.push(...found);
        diagnostics.push({ symbol: it.symbol, tf, status: "Evaluated", candles: chk.candles.length, findings: new Set(found.map(x => x.id)).size, issues });
        if (found.length) {
          const earliest = Math.min(...found.map(x => x.anchors[0].t)), start = Math.max(0, chk.candles.findIndex(x => x.t === earliest) - 10);
          evidence[`${it.symbol}|${tf}`] = { candles: chk.candles.slice(start), indicators: Object.fromEntries(Object.entries(ind).map(([key, values]) => [key, values.slice(start).map((x: number) => Number.isFinite(x) ? x : null)])) as DivEvidence["indicators"] };
        }
      }
    }
    return { findings, diagnostics, evidence, quotes, at };
  });