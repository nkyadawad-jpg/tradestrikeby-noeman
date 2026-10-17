import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { ema, type Candle } from "./indicators";
import { HP_INDICES } from "./hp.functions";
import {
  EMS_CONDS, EMS_TFS, cleanEms, detectEms, emaWarmup, emsAggregate, lastIsForming,
  type EmsEvent, type EmsPeriod, type EmsTf,
} from "./ems-scan";

export type { EmsEvent };
export type EmsSymbolDiag = { symbol: string; status: "evaluated" | "insufficient" | "stale" | "error"; reasons: string[] };
export type EmsScanResult = { events: EmsEvent[]; diag: EmsSymbolDiag[]; ltp: Record<string, { lp: number; chp: number; name?: string }>; at: number };

const itemSchema = z.object({ symbol: z.string().min(1).max(40), kind: z.enum(["index", "fno", "other", "custom"]) });
const settingsSchema = z.object({
  bufferMode: z.enum(["pct", "atr"]), bufferPct: z.number().min(0).max(10), bufferAtr: z.number().min(0).max(5), crossWithin: z.number().int().min(1).max(20),
  nearMode: z.enum(["pct", "atr"]), nearPct: z.number().min(0.01).max(20), nearAtr: z.number().min(0.05).max(10),
  retestLookback: z.number().int().min(2).max(60), retestTolPct: z.number().min(0).max(10), retestVolume: z.boolean(),
  rejectMode: z.enum(["wick", "close"]), holdCandles: z.number().int().min(1).max(100), volumeConfirm: z.boolean(), minRelVol: z.number().min(0).max(20),
});

export const fyOfEms = (it: { symbol: string; kind: string }) => {
  if (it.kind === "index") return HP_INDICES.find(x => x.label === it.symbol)?.fy ?? it.symbol;
  if (it.symbol.includes(":")) return it.symbol.toUpperCase();
  return `NSE:${it.symbol.toUpperCase()}-EQ`;
};

/** Calendar days of daily history needed to initialise the largest selected EMA on each higher timeframe. */
function dailyDays(tfs: EmsTf[], maxP: number) {
  const need = (bars: number, perDay: number) => Math.ceil(((bars + 15) * perDay) * 1.45);
  let d = 0;
  if (tfs.includes("D")) d = Math.max(d, need(emaWarmup(maxP), 1));
  if (tfs.includes("W")) d = Math.max(d, need(emaWarmup(maxP), 5));
  if (tfs.includes("M")) d = Math.max(d, need(emaWarmup(maxP), 21));
  return Math.min(d, 6600);
}

async function loadSeries(f: typeof import("./fyers.server"), token: string, fy: string, tfs: EmsTf[], maxP: number) {
  const out: Partial<Record<EmsTf, Candle[]>> = {};
  if (tfs.some(t => t === "D" || t === "W" || t === "M")) {
    const daily = await f.fetchDailyLong(token, fy, dailyDays(tfs, maxP));
    if (tfs.includes("D")) out.D = daily;
    if (tfs.includes("W")) out.W = emsAggregate(daily, "W");
    if (tfs.includes("M")) out.M = emsAggregate(daily, "M");
  }
  if (tfs.includes("1H") || tfs.includes("4H")) {
    // Fyers caps 60m history per request (~100 days); 4H EMA200 needs ~145 sessions, so it may be insufficient.
    const days = tfs.includes("4H") && maxP >= 200 ? 99 : Math.min(99, Math.ceil(emaWarmup(maxP) / 6 * 1.6) + 5);
    const hourly = await f.fetchCandles15(token, fy, days, "60");
    if (tfs.includes("1H")) out["1H"] = hourly;
    if (tfs.includes("4H")) out["4H"] = emsAggregate(hourly, "4H");
  }
  return out;
}

export const scanEmsStrike = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(itemSchema).min(1).max(40),
    tfs: z.array(z.enum(EMS_TFS)).min(1),
    periods: z.array(z.union([z.literal(20), z.literal(50), z.literal(200)])).min(1),
    conds: z.array(z.enum(EMS_CONDS)).min(1),
    mode: z.enum(["closed", "intrabar"]),
    settings: settingsSchema,
    minAvgVolume: z.number().min(0),
  }).parse(i))
  .handler(async ({ data }): Promise<EmsScanResult> => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected — click Connect Fyers and log in (daily).");
    const now = Date.now(), maxP = Math.max(...data.periods) as EmsPeriod;
    const events: EmsEvent[] = [], diag: EmsSymbolDiag[] = [];
    let ltp: EmsScanResult["ltp"] = {};
    try { const q = await f.fetchQuotes(token, data.items.map(fyOfEms)); for (const it of data.items) { const v = q[fyOfEms(it)]; if (v) ltp[it.symbol] = v; } } catch { ltp = {}; }
    for (const it of data.items) {
      const fy = fyOfEms(it), reasons: string[] = [];
      try {
        const series = await loadSeries(f, token, fy, data.tfs, maxP);
        let evaluated = false, insufficient = false, stale = false;
        for (const tf of data.tfs) {
          const chk = cleanEms(series[tf] ?? [], tf, now);
          reasons.push(...chk.issues.map(x => `${tf}: ${x}`));
          if (chk.stale) { stale = true; continue; }
          let c = chk.candles;
          const forming = lastIsForming(c, tf, now);
          if (forming && data.mode === "closed") c = c.slice(0, -1);
          const avgV = c.slice(-20).reduce((a, b) => a + b.v, 0) / Math.max(1, Math.min(20, c.length));
          if (data.minAvgVolume > 0 && it.kind !== "index" && avgV < data.minAvgVolume) { reasons.push(`${tf}: average volume ${Math.round(avgV)} below liquidity filter`); continue; }
          for (const p of data.periods) {
            if (c.length < emaWarmup(p) + 2) { insufficient = true; reasons.push(`${tf}: ${c.length} candles — EMA ${p} needs ${emaWarmup(p) + 2}`); continue; }
            const e = ema(c.map(x => x.c), p);
            if (!e.slice(p - 1).every(Number.isFinite)) { reasons.push(`${tf}: EMA ${p} calculation error`); continue; }
            evaluated = true;
            events.push(...detectEms(it.symbol, tf, c, p, data.conds, data.settings, forming && data.mode === "intrabar"));
          }
        }
        diag.push({ symbol: it.symbol, status: evaluated ? "evaluated" : stale ? "stale" : insufficient ? "insufficient" : "error", reasons });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) throw new Error("Fyers session expired — reconnect Fyers.");
        diag.push({ symbol: it.symbol, status: "error", reasons: [msg.slice(0, 160)] });
      }
    }
    return { events, diag, ltp, at: now };
  });

export type EmsChart = { candles: Candle[]; e20: number[]; e50: number[]; e200: number[]; forming: boolean };
export const emsChart = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({ item: itemSchema, tf: z.enum(EMS_TFS) }).parse(i))
  .handler(async ({ data }): Promise<EmsChart> => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected.");
    const series = await loadSeries(f, token, fyOfEms(data.item), [data.tf], 200);
    const c = cleanEms(series[data.tf] ?? [], data.tf, Date.now()).candles, cl = c.map(x => x.c), keep = 150;
    const cut = <T,>(a: T[]) => a.slice(-keep);
    return { candles: cut(c), e20: cut(ema(cl, 20)), e50: cut(ema(cl, 50)), e200: cl.length >= emaWarmup(200) ? cut(ema(cl, 200)) : [], forming: lastIsForming(c, data.tf, Date.now()) };
  });
