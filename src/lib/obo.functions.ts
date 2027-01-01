import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { DEFAULT_OBO, analyzeContract, bbCheck, type OboConfig, type OboContract, type OboHit, type OboMissing } from "./obo-scan";
import { FNO_UNIVERSE, FNO_INDICES, FNO_STOCKS } from "./fno-universe";

export type { OboHit, OboMissing };
export { FNO_UNIVERSE, FNO_INDICES, FNO_STOCKS };
/** Full NSE F&O universe: supported indices plus the shared current stock list. */
export const OBO_DEFAULT_UNIVERSE = FNO_UNIVERSE;

export const fyersStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { TOKEN_COOKIE } = await import("./fyers.server");
  return { connected: !!getCookie(TOKEN_COOKIE) };
});

export const scanOptionBreakouts = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z.object({
      symbols: z.array(z.string().min(1).max(20)).min(1).max(20),
      nearby: z.boolean().default(true),
      expiryIndex: z.number().int().min(0).max(3).default(0),
      config: z.object({
        mode: z.enum(["early", "confirmed"]), pivot: z.number().int().min(2).max(6),
        freshMax: z.number().min(0).max(20), extendedMax: z.number().min(0).max(40),
        callRsi: z.number().min(50).max(80), putRsi: z.number().min(50).max(80), watchRsi: z.number().min(40).max(60),
        minVolRatio: z.number().min(0).max(5), maxSpreadPct: z.number().min(0).max(20), minVolume: z.number().min(0),
      }).partial().optional(),
    }).parse(i),
  )
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected — click Connect Fyers and log in (daily).");
    const cfg: OboConfig = { ...DEFAULT_OBO, ...(data.config ?? {}) };
    const hits: OboHit[] = [], missing: OboMissing[] = [];
    let checked = 0, noSetup = 0, authError: string | null = null;
    let cursor = 0;
    const work = async () => {
      while (cursor < data.symbols.length && !authError) {
        const sym = data.symbols[cursor++]!.toUpperCase().trim();
        const under = f.toFyersUnderlying(sym);
        try {
          let chain = await f.fetchChain(token, under, 3);
          const exp = chain.expiries[data.expiryIndex];
          if (data.expiryIndex > 0 && exp) chain = await f.fetchChain(token, under, 3, exp.ts);
          const expiry = exp?.label ?? chain.expiries[0]?.label ?? "—";
          const strikes = [...new Set(chain.rows.map(r => r.strike))].sort((a, b) => a - b);
          if (!strikes.length || !chain.spot) { missing.push({ ...blank(sym, chain.spot), reason: "OPTION DATA UNAVAILABLE — empty chain" }); continue; }
          const ai = strikes.reduce((b, s, i) => (Math.abs(s - chain.spot) < Math.abs(strikes[b]! - chain.spot) ? i : b), 0);
          const atm = strikes[ai]!;
          const pick = data.nearby ? [ai - 1, ai, ai + 1] : [ai];
          for (const side of ["CE", "PE"] as const) {
            for (const si of pick) {
              const strike = strikes[si];
              const row = chain.rows.find(r => r.strike === strike && r.type === side);
              if (!row || strike === undefined) continue;
              const itm = side === "CE" ? strike < atm : strike > atm;
              const k: OboContract = {
                underlying: sym, spot: chain.spot, atm, symbol: row.symbol, strike, side, expiry, ltp: row.ltp, chgPct: row.chgPct,
                bid: row.bid, ask: row.ask, volume: row.volume, oi: row.oi, oiChg: row.oiChg,
                moneyness: strike === atm ? "ATM" : itm ? "ITM" : "OTM",
              };
              try {
                const candles = await f.fetchCandles15(token, row.symbol, 12);
                const r = analyzeContract(k, candles, cfg);
                if (r.status === "ok") {
                  try {
                    const c5 = await f.fetchCandles15(token, row.symbol, 3, "5");
                    const done = c5.length && c5[c5.length - 1]!.t + 5 * 60_000 > Date.now() ? c5.slice(0, -1) : c5;
                    r.bb["5m"] = bbCheck(done);
                  } catch { /* 5M BB stays unavailable */ }
                  hits.push(r);
                } else if (r.reason.startsWith("OPTION DATA")) missing.push(r); else noSetup++;
                checked++;
              } catch (e) {
                if (isAuth(e)) { authError = "Fyers session expired — reconnect Fyers."; return; }
                missing.push({ ...k, status: "unavailable", reason: `OPTION DATA UNAVAILABLE — ${e instanceof Error ? e.message : "fetch failed"}` });
              }
            }
          }
        } catch (e) {
          if (isAuth(e)) { authError = "Fyers session expired — reconnect Fyers."; return; }
          missing.push({ ...blank(sym, 0), reason: `OPTION DATA UNAVAILABLE — ${e instanceof Error ? e.message : "chain failed"}` });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, data.symbols.length) }, work));
    hits.sort((a, b) => b.score - a.score);
    return { hits, missing, checked, noSetup, authError, ranAt: Date.now() };
  });

const isAuth = (e: unknown) => /token|auth|-16\b|-15\b|-8\b|401|403/i.test(e instanceof Error ? e.message : String(e));

function blank(sym: string, spot: number): Omit<OboMissing, "reason"> {
  return { underlying: sym, spot, atm: 0, symbol: "—", strike: 0, side: "CE", expiry: "—", ltp: 0, chgPct: 0, bid: 0, ask: 0, volume: 0, oi: null, oiChg: null, moneyness: "ATM", status: "unavailable" };
}
