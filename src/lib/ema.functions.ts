import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeEma, weeklyCombo, type EmaSignal } from "./ema-scan";
import { resample, type Candle } from "./indicators";
import { HP_INDICES } from "./hp.functions";

export type { EmaSignal };

function dropForming(c: Candle[], r: string, now: number) {
  const lc = c[c.length - 1]; if (!lc) return c;
  if (r === "D") {
    const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
    if (l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 15 * 60 + 30) return c.slice(0, -1);
    return c;
  }
  return lc.t + Number(r) * 60_000 > now ? c.slice(0, -1) : c;
}

export const scanEma = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), universe: z.enum(["index", "fno", "other"]) })).min(1).max(12),
    tf: z.enum(["60", "D", "W"]),
    minScore: z.number().min(0).max(100),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected — click Connect Fyers and log in (daily).");
    const now = Date.now();
    const signals: EmaSignal[] = []; const missing: { symbol: string; reason: string }[] = [];
    const fyOf = (it: { symbol: string; universe: string }) => it.universe === "index" ? (HP_INDICES.find(x => x.label === it.symbol)?.fy ?? it.symbol) : `NSE:${it.symbol}-EQ`;
    let quotes: Record<string, { lp: number; chp: number }> = {};
    try { quotes = await f.fetchQuotes(token, data.items.map(fyOf)); } catch { /* fall back to candle close */ }
    for (const it of data.items) {
      const fy = it.universe === "index" ? (HP_INDICES.find(x => x.label === it.symbol)?.fy ?? it.symbol) : `NSE:${it.symbol}-EQ`;
      try {
        let base: Candle[], htf: Candle[];
        if (data.tf === "W") {
          const daily = dropForming(await f.fetchDailyLong(token, fy, 1560), "D", now);
          const wk = resample(daily, "weekly").slice(0, -1);
          if (wk.length < 210) { missing.push({ symbol: it.symbol, reason: "Not enough weekly history for 200 EMA (~4 years)" }); continue; }
          const sigs = analyzeEma(it.symbol, "Weekly", wk, resample(daily, "monthly").slice(0, -1), data.minScore);
          for (const s of sigs) {
            s.mtf = weeklyCombo(s, wk, daily);
            if (s.mtf) { s.setup = s.mtf.category; s.reasons.push(s.mtf.htfTest, ...(s.mtf.ltfTest ? [s.mtf.ltfTest] : []), ...(s.mtf.ltfMomentum ? ["Daily 5/13/26 confluence"] : [])); }
          }
          signals.push(...sigs); continue;
        }
        if (data.tf === "D") {
          base = dropForming(await f.fetchDailyLong(token, fy, 720), "D", now);
          htf = resample(base, "weekly").slice(0, -1);
        } else {
          base = dropForming(await f.fetchCandles15(token, fy, 60, "60"), "60", now);
          htf = resample(base, "daily").slice(0, -1);
        }
        if (base.length < 210) { missing.push({ symbol: it.symbol, reason: "Not enough completed candles for 200 EMA" }); continue; }
        signals.push(...analyzeEma(it.symbol, data.tf === "D" ? "Daily" : "1-Hour", base, htf, data.minScore));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) throw new Error("Fyers session expired — reconnect Fyers.");
        missing.push({ symbol: it.symbol, reason: msg.slice(0, 120) });
      }
    }
    for (const s of signals) {
      const it = data.items.find(x => x.symbol === s.symbol); const q = it ? quotes[fyOf(it)] : undefined;
      if (q && q.lp > 0) { s.ltp = +q.lp.toFixed(2); s.ltpChg = +q.chp.toFixed(2); s.price = s.ltp; }
    }
    return { signals, missing, at: now };
  });
