import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeMomentum, type MhSignal } from "./momentum-scan";
import { resample, type Candle } from "./indicators";
import { HP_INDICES } from "./hp.functions";

export type { MhSignal };

const RES_MIN: Record<string, number> = { "15": 15, "60": 60 };

function dropForming(c: Candle[], r: string, now: number) {
  const lc = c[c.length - 1]; if (!lc) return c;
  if (r === "D") {
    const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
    if (l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 15 * 60 + 30) return c.slice(0, -1);
    return c;
  }
  return lc.t + RES_MIN[r]! * 60_000 > now ? c.slice(0, -1) : c;
}

export const scanMomentum = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), universe: z.enum(["index", "fno", "other"]) })).min(1).max(12),
    style: z.enum(["intraday", "positional"]),
    cfg: z.object({ volMult: z.number().min(1).max(5), bufferPct: z.number().min(0).max(3), rsiBull: z.number().min(40).max(80), rsiBear: z.number().min(20).max(60), minBodyPct: z.number().min(0).max(100), lookback: z.number().int().min(8).max(60) }),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected — click Connect Fyers and log in (daily).");
    const now = Date.now();
    const trig = data.style === "intraday" ? "15" : "D";
    // Fyers rejects daily history ranges > 366 days with "Invalid input".
    const days = data.style === "intraday" ? 20 : 360;
    const get = async (fy: string) => {
      const base = dropForming(await f.fetchCandles15(token, fy, days, trig), trig, now);
      const htf = data.style === "intraday" ? resample(base, "hourly") : resample(base, "weekly");
      return { base, htf };
    };
    let bench: Candle[] | null = null;
    try { bench = (await get("NSE:NIFTY50-INDEX")).base; } catch { bench = null; }
    const signals: MhSignal[] = []; const missing: { symbol: string; reason: string }[] = [];
    for (const it of data.items) {
      const fy = it.universe === "index" ? (HP_INDICES.find(x => x.label === it.symbol)?.fy ?? it.symbol) : `NSE:${it.symbol}-EQ`;
      try {
        const { base, htf } = await get(fy);
        if (base.length < 60) { missing.push({ symbol: it.symbol, reason: "DATA_ERROR — not enough completed candles" }); continue; }
        signals.push(...analyzeMomentum(it.symbol, it.universe, data.style, base, htf, bench, data.cfg));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) throw new Error("Fyers session expired — reconnect Fyers.");
        missing.push({ symbol: it.symbol, reason: `DATA_ERROR — ${msg.slice(0, 120)}` });
      }
    }
    let regime: { label: string; nifty: number; changePct: number } | null = null;
    if (bench && bench.length > 55) {
      const cl = bench.map(x => x.c), n = cl.length - 1;
      const e50 = cl.slice(-50).reduce((s, x) => s + x, 0) / 50;
      const e20 = cl.slice(-20).reduce((s, x) => s + x, 0) / 20;
      const label = cl[n]! > e20 && e20 > e50 ? "Bullish" : cl[n]! < e20 && e20 < e50 ? "Bearish" : "Range / Mixed";
      regime = { label, nifty: +cl[n]!.toFixed(2), changePct: +((cl[n]! / cl[n - 1]! - 1) * 100).toFixed(2) };
    }
    return { signals, missing, regime, at: now };
  });
