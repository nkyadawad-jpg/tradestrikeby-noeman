/** Buyer-only (long CE / long PE) 2–4 day plan derived from an existing Ask Analyst report. Pure; never alters the report. */
export type BuyerSide = {
  type: "CE" | "PE"; trigger: number; strike: number | null; premium: number | null;
  premiumStop: number | null; underlyingStop: number; targets: number[]; oiExit: string;
};
export type BuyerPlan = {
  daysToExpiry: number | null; expiryNote: string; window: string;
  preferred: "CALL" | "PUT" | "NONE"; call: BuyerSide; put: BuyerSide;
  oiMap: string[]; noTrade: string[]; timeStop: string;
  sizing: (capital: number, riskPct: number, lot: number | null, side: BuyerSide) => { risk: number; lots: number | null };
};

type Row = { strike: number; ceOi: number; peOi: number; ceChg: number; peChg: number };
export type BuyerInput = {
  price: number; bias: "BULLISH" | "BEARISH" | "NEUTRAL"; atr: number; conflicts: string[];
  bull: { confirm: number; targets: number[]; invalidation: number };
  bear: { confirm: number; targets: number[]; invalidation: number };
  options: { expiry: string; expiryTs?: string | null; pcr: number | null; callWall: number | null; putWall: number | null; rows: Row[]; premiums?: { strike: number; type: "CE" | "PE"; ltp: number }[] } | null;
};

const r2 = (v: number) => +v.toFixed(2);
export const PREMIUM_STOP_PCT = 0.35;

export function tradingDaysUntil(expiryMs: number, now: number) {
  let d = 0; const t = new Date(now);
  t.setUTCHours(0, 0, 0, 0);
  const end = new Date(expiryMs); end.setUTCHours(0, 0, 0, 0);
  while (t < end) { t.setUTCDate(t.getUTCDate() + 1); const w = t.getUTCDay(); if (w !== 0 && w !== 6) d++; }
  return d;
}

export function lotsFor(capital: number, riskPct: number, premiumRisk: number | null, lot: number | null) {
  const risk = r2(capital * riskPct / 100);
  if (!premiumRisk || !lot || premiumRisk <= 0) return { risk, lots: null };
  return { risk, lots: Math.floor(risk / (premiumRisk * lot)) };
}

export function buildBuyerPlan(x: BuyerInput, now = Date.now()): BuyerPlan {
  const o = x.options, strikes = o ? o.rows.map(r => r.strike).sort((a, b) => a - b) : [];
  const step = strikes.length > 1 ? Math.min(...strikes.slice(1).map((s, i) => s - strikes[i]!).filter(v => v > 0)) : 0;
  const atm = strikes.length ? strikes.reduce((m, s) => Math.abs(s - x.price) < Math.abs(m - x.price) ? s : m) : null;
  const prem = (s: number | null, t: "CE" | "PE") => s == null ? null : o?.premiums?.find(p => p.strike === s && p.type === t)?.ltp ?? null;
  const ts = o?.expiryTs ? Number(o.expiryTs) * (Number(o.expiryTs) < 1e12 ? 1000 : 1) : NaN;
  const dte = Number.isFinite(ts) ? tradingDaysUntil(ts, now) : null;
  const expiryNote = dte == null ? `Expiry ${o?.expiry ?? "unavailable"} — check days left before buying.`
    : dte < 2 ? `Only ${dte} trading day(s) to expiry ${o!.expiry} — time decay is severe; use the next expiry for a 2–4 day hold.`
    : `${dte} trading days to expiry ${o!.expiry}.`;
  const hold = dte == null ? 4 : Math.max(1, Math.min(4, dte - 1));
  const callTrig = r2(Math.max(x.bull.confirm, o?.callWall != null && o.callWall - x.price < x.atr ? o.callWall : x.bull.confirm));
  const putTrig = r2(Math.min(x.bear.confirm, o?.putWall != null && x.price - o.putWall < x.atr ? o.putWall : x.bear.confirm));
  const ceStrike = atm == null ? null : atm >= x.price ? atm : atm + step;
  const peStrike = atm == null ? null : atm <= x.price ? atm : atm - step;
  const side = (type: "CE" | "PE"): BuyerSide => {
    const s = type === "CE" ? ceStrike : peStrike, p = prem(s, type);
    const bull = type === "CE";
    const walls = bull ? strikes.filter(k => k > callTrig).slice(0, 0) : [];
    void walls;
    const oiTargets = o ? o.rows.filter(r => bull ? r.strike > callTrig : r.strike < putTrig).sort((a, b) => bull ? b.ceOi - a.ceOi : b.peOi - a.peOi).slice(0, 1).map(r => r.strike) : [];
    const targets = [...new Set([...(bull ? x.bull.targets : x.bear.targets).slice(0, 2), ...oiTargets])].sort((a, b) => bull ? a - b : b - a).slice(0, 2);
    return {
      type, trigger: bull ? callTrig : putTrig, strike: s, premium: p, premiumStop: p == null ? null : r2(p * (1 - PREMIUM_STOP_PCT)),
      underlyingStop: r2(bull ? Math.max(x.bull.invalidation, callTrig - x.atr) : Math.min(x.bear.invalidation, putTrig + x.atr)),
      targets: targets.map(r2),
      oiExit: bull ? `Exit if put support shifts below ${o?.putWall ?? "the current put wall"} or fresh call writing builds at/below ${ceStrike ?? "the bought strike"}.`
        : `Exit if call resistance shifts above ${o?.callWall ?? "the current call wall"} or fresh put writing builds at/above ${peStrike ?? "the bought strike"}.`,
    };
  };
  const call = side("CE"), put = side("PE");
  const noTrade: string[] = [];
  if (o?.callWall != null && o.putWall != null && x.price > o.putWall && x.price < o.callWall && o.callWall - o.putWall < 2 * x.atr) noTrade.push(`Price is trapped between put wall ${o.putWall} and call wall ${o.callWall} (narrower than 2× daily ATR) — wait for a break.`);
  if (o?.pcr != null && o.pcr > 0.9 && o.pcr < 1.1) noTrade.push(`PCR ${o.pcr} is neutral — no clear writer bias.`);
  if (x.conflicts.length) noTrade.push(`${x.conflicts.length} signal conflict(s) in this report — reduce size or wait.`);
  if (!o) noTrade.push("No option chain available — buyer plan cannot use OI.");
  const preferred = x.bias === "BULLISH" ? "CALL" : x.bias === "BEARISH" ? "PUT" : "NONE";
  return {
    daysToExpiry: dte, expiryNote, window: `Hold 2–${Math.max(2, hold)} trading days, never into the expiry-day afternoon.`,
    preferred, call, put, noTrade,
    oiMap: o ? [`Put wall (support) ${o.putWall ?? "—"}`, `Call wall (resistance) ${o.callWall ?? "—"}`, `PCR ${o.pcr ?? "—"}`] : [],
    timeStop: "Exit if target 1 is not reached by the end of day 2, or by expiry morning, whichever comes first.",
    sizing: (capital, riskPct, lot, s) => lotsFor(capital, riskPct, s.premium != null && s.premiumStop != null ? s.premium - s.premiumStop : null, lot),
  };
}
