import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { checkOpen15, immediateOtm, DEFAULT_OPEN15, type Open15Check } from "./obo-open15";
import { FNO_INDICES } from "./fno-universe";

export type Open15Row = Open15Check & {
  underlying: string; isIndex: boolean; spot: number; side: "CE" | "PE";
  symbol: string; strike: number; ltp: number; volume: number; oi: number | null; expiry: string;
};

/** Scans the option chart (15M) of each underlying's immediate OTM CE and PE. */
export const scanOpen15 = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    symbols: z.array(z.string().min(1).max(20)).min(1).max(10),
    rsiMin: z.number().min(50).max(80).optional(), volMult: z.number().min(0).max(5).optional(),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { rows: [] as Open15Row[], missing: [] as { sym: string; reason: string }[], error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const cfg = { ...DEFAULT_OPEN15, ...(data.rsiMin != null ? { rsiMin: data.rsiMin } : {}), ...(data.volMult != null ? { volMult: data.volMult } : {}) };
    const rows: Open15Row[] = []; const missing: { sym: string; reason: string }[] = [];
    const now = Date.now();
    for (const sym of data.symbols) {
      try {
        const ch = await f.fetchChain(token, f.toFyersUnderlying(sym), 3);
        if (!ch.spot || !ch.rows.length) { missing.push({ sym, reason: "Empty option chain" }); continue; }
        for (const side of ["CE", "PE"] as const) {
          const strike = immediateOtm(ch.rows.map(r => r.strike), ch.spot, side);
          const r = ch.rows.find(x => x.strike === strike && x.type === side);
          if (!r) continue;
          let c = await f.fetchCandles15(token, r.symbol, 7);
          const l = c[c.length - 1]; if (l && l.t + 15 * 60_000 > now) c = c.slice(0, -1);
          const chk = checkOpen15(c, cfg);
          if (!chk) { missing.push({ sym: `${sym} ${side}`, reason: "No completed opening 15M option candle yet" }); continue; }
          rows.push({ ...chk, underlying: sym, isIndex: FNO_INDICES.includes(sym), spot: ch.spot, side,
            symbol: r.symbol, strike: r.strike, ltp: r.ltp, volume: r.volume, oi: r.oi, expiry: ch.expiries[0]?.label ?? "—" });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16\b|-15\b|-8\b|401|403/i.test(msg)) return { rows, missing, error: "Fyers session expired — reconnect Fyers." };
        missing.push({ sym, reason: msg.slice(0, 100) });
      }
    }
    return { rows, missing, error: null as string | null };
  });
