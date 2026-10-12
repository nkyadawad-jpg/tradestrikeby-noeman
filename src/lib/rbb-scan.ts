/** Pure RSI + Bollinger Band + EMA scan engine. No data fetching here — works on completed candles only. */
import type { Candle } from "./indicators";
import { ema as emaSeries, rsiSeries } from "./indicators";

export type RbbTf = "monthly" | "weekly" | "daily" | "hourly";
export const RBB_TFS: RbbTf[] = ["monthly", "weekly", "daily", "hourly"];
export const RBB_TF_LABEL: Record<RbbTf, string> = { monthly: "Monthly", weekly: "Weekly", daily: "Daily", hourly: "Hourly" };

export type PriceSource = "close" | "open" | "high" | "low" | "typical";
export const srcValue = (c: Candle, s: PriceSource) =>
  s === "open" ? c.o : s === "high" ? c.h : s === "low" ? c.l : s === "typical" ? (c.h + c.l + c.c) / 3 : c.c;

/* ---------- Bollinger Bands ---------- */
export function bollinger(values: number[], period = 20, sdMult = 2) {
  const len = values.length;
  const mid = new Array<number>(len).fill(NaN), up = mid.slice(), lo = mid.slice(), width = mid.slice();
  for (let i = period - 1; i < len; i++) {
    let sum = 0;
    for (let k = i - period + 1; k <= i; k++) sum += values[k]!;
    const m = sum / period;
    let v = 0;
    for (let k = i - period + 1; k <= i; k++) v += (values[k]! - m) ** 2;
    const sd = Math.sqrt(v / period);
    mid[i] = m; up[i] = m + sdMult * sd; lo[i] = m - sdMult * sd;
    width[i] = m ? ((up[i]! - lo[i]!) / m) * 100 : NaN;
  }
  return { mid, up, lo, width };
}

/* ---------- Conditions ---------- */
export type BandCondition =
  | "cross_above" | "close_above" | "touch" | "reject" | "approach" | "return_inside" | "acts_resistance" | "acts_support"
  | "cross_below" | "close_below";
export type RsiCondition =
  | "above" | "below" | "cross_above" | "cross_below" | "support_near" | "resistance_near"
  | "recover_above" | "lose" | "bull_divergence" | "bear_divergence" | "in_range";
export type EmaCondition =
  | "price_above" | "price_below" | "cross_above" | "cross_below" | "acts_support" | "acts_resistance"
  | "reclaim" | "reject" | "slope_rising" | "slope_falling";

export type Cond =
  | { id: string; kind: "bb"; band: "upper" | "middle" | "lower"; cond: BandCondition; tf: RbbTf; period: number; sd: number; source: PriceSource; tolPct: number; lookback: number }
  | { id: string; kind: "rsi"; cond: RsiCondition; tf: RbbTf; period: number; level: number; level2?: number; tol: number; lookback: number }
  | { id: string; kind: "ema"; cond: EmaCondition; tf: RbbTf; period: number; lookback: number }
  | { id: string; kind: "confluence"; tf: RbbTf; mode: "price_above_20" | "price_above_50" | "price_above_200" | "20_above_50" | "50_above_200" | "stack_bull" | "price_below_20" | "price_below_50" | "price_below_200" | "20_below_50" | "50_below_200" | "stack_bear" };

export type CondGroup = { id: string; label: string; join: "AND" | "OR"; conds: Cond[] };
export type RbbConfig = {
  groups: CondGroup[];
  groupJoin: "AND" | "OR";
  showPartial: boolean;
  /** Optional band-distance filters */
  withinMidPct?: number; withinUpPct?: number; withinLoPct?: number;
  squeeze?: boolean; expansion?: boolean;
};

export type CondVerdict = { id: string; label: string; tf: RbbTf; pass: boolean; triggered: boolean; detail: string };
export type RbbResult = {
  symbol: string; fno: boolean; isIndex: boolean; ltp: number | null; ltpChg: number | null; close: number;
  status: "FULL MATCH" | "PARTIAL MATCH" | "TRIGGERED" | "WATCHLIST";
  verdicts: CondVerdict[]; matched: number; total: number; score: number;
  rsi: Partial<Record<RbbTf, number>>;
  bb: Partial<Record<RbbTf, { up: number; mid: number; lo: number; width: number; distUp: number; distMid: number; distLo: number }>>;
  ema: Partial<Record<RbbTf, { e20: number; e50: number; e200: number }>>;
  dataTime: number; insufficient: string[];
};

/* ---------- Timeframe series cache ---------- */
export type TfData = Partial<Record<RbbTf, Candle[]>>;

function bbAt(c: Candle[], period: number, sd: number, source: PriceSource) {
  const vals = c.map(x => srcValue(x, source));
  return { ...bollinger(vals, period, sd), i: c.length - 1, c };
}

function evalBand(cond: Extract<Cond, { kind: "bb" }>, data: TfData): CondVerdict {
  const label = `${cond.band === "upper" ? "Upper" : cond.band === "middle" ? "Middle" : "Lower"} BB — ${cond.cond.replace(/_/g, " ")}`;
  const c = data[cond.tf];
  if (!c || c.length < cond.period + 10) return { id: cond.id, label, tf: cond.tf, pass: false, triggered: false, detail: "INSUFFICIENT DATA" };
  const { up, mid, lo, i } = bbAt(c, cond.period, cond.sd, cond.source);
  const band = cond.band === "upper" ? up : cond.band === "middle" ? mid : lo;
  if (!Number.isFinite(band[i])) return { id: cond.id, label, tf: cond.tf, pass: false, triggered: false, detail: "INSUFFICIENT DATA" };
  const lb = Math.max(1, cond.lookback), tol = cond.tolPct / 100;
  const last = c[i]!, b = band[i]!;
  const recent = (k: number) => c.slice(Math.max(0, i - lb + 1 - k), i + 1);
  let pass = false, triggered = false, detail = "";
  const close = last.c;
  switch (cond.cond) {
    case "cross_above": {
      for (let k = i - lb + 1; k <= i; k++) if (k > 0 && c[k - 1]!.c <= band[k - 1]! && c[k]!.c > band[k]!) { triggered = true; break; }
      pass = triggered; detail = triggered ? `Crossed above within last ${lb} candle(s)` : `No cross above in last ${lb} candle(s)`; break;
    }
    case "cross_below": {
      for (let k = i - lb + 1; k <= i; k++) if (k > 0 && c[k - 1]!.c >= band[k - 1]! && c[k]!.c < band[k]!) { triggered = true; break; }
      pass = triggered; detail = triggered ? `Crossed below within last ${lb} candle(s)` : `No cross below in last ${lb} candle(s)`; break;
    }
    case "close_above": pass = close > b; detail = `Close ${close.toFixed(2)} vs band ${b.toFixed(2)}`; break;
    case "close_below": pass = close < b; detail = `Close ${close.toFixed(2)} vs band ${b.toFixed(2)}`; break;
    case "touch": pass = Math.abs(close - b) / b <= tol || (last.h >= b && last.l <= b); detail = `Close ${(((close - b) / b) * 100).toFixed(2)}% from band (tol ${cond.tolPct}%)`; break;
    case "approach": pass = close < b && (b - close) / b <= tol; detail = `Close ${(((b - close) / b) * 100).toFixed(2)}% below band`; break;
    case "reject": {
      const rs = recent(0);
      pass = rs.some(x => x.h >= b * (1 - tol) && x.c < b && x.c < x.o);
      detail = pass ? "Touched band and closed back below with a weaker candle" : "No rejection candle at band"; break;
    }
    case "return_inside": {
      const win = recent(1);
      const wasOutside = win.slice(0, -1).some((x, k2) => { const bi = i - (win.length - 1) + k2; return cond.band === "lower" ? x.c < lo[bi]! : x.c > up[bi]!; });
      const inside = cond.band === "lower" ? close > b : close < b;
      pass = wasOutside && inside; triggered = pass;
      detail = pass ? "Closed back inside the band after an outside close" : "No outside-then-inside sequence"; break;
    }
    case "acts_resistance": {
      const rs = recent(0);
      pass = rs.some(x => x.h >= b * (1 - tol) && x.c < b);
      detail = pass ? "High reached band, close stayed below — resistance behaviour" : "No resistance behaviour at band"; break;
    }
    case "acts_support": {
      const rs = recent(0);
      pass = rs.some(x => x.l <= b * (1 + tol) && x.c > b);
      detail = pass ? "Low reached band, close held above — support behaviour" : "No support behaviour at band"; break;
    }
  }
  return { id: cond.id, label, tf: cond.tf, pass, triggered, detail };
}

function evalRsi(cond: Extract<Cond, { kind: "rsi" }>, data: TfData): CondVerdict {
  const label = `RSI ${cond.cond.replace(/_/g, " ")} ${cond.level}${cond.cond === "in_range" ? `–${cond.level2 ?? cond.level}` : ""}`;
  const c = data[cond.tf];
  if (!c || c.length < cond.period + 15) return { id: cond.id, label, tf: cond.tf, pass: false, triggered: false, detail: "INSUFFICIENT DATA" };
  const r = rsiSeries(c.map(x => x.c), cond.period);
  const i = r.length - 1, cur = r[i]!, prev = r[i - 1]!;
  if (!Number.isFinite(cur)) return { id: cond.id, label, tf: cond.tf, pass: false, triggered: false, detail: "INSUFFICIENT DATA" };
  const lb = Math.max(1, cond.lookback), lvl = cond.level, tol = cond.tol;
  let pass = false, triggered = false, detail = `RSI ${cur.toFixed(1)}`;
  switch (cond.cond) {
    case "above": pass = cur > lvl; break;
    case "below": pass = cur < lvl; break;
    case "cross_above": for (let k = i - lb + 1; k <= i; k++) if (k > 0 && r[k - 1]! <= lvl && r[k]! > lvl) { triggered = true; break; } pass = triggered; detail += triggered ? ` — crossed above ${lvl} within ${lb} candle(s)` : ` — no cross above ${lvl}`; break;
    case "cross_below": for (let k = i - lb + 1; k <= i; k++) if (k > 0 && r[k - 1]! >= lvl && r[k]! < lvl) { triggered = true; break; } pass = triggered; detail += triggered ? ` — crossed below ${lvl} within ${lb} candle(s)` : ` — no cross below ${lvl}`; break;
    case "support_near": pass = Math.abs(cur - lvl) <= tol && cur >= prev; detail += ` (tol ±${tol}, rising)`; break;
    case "resistance_near": pass = Math.abs(cur - lvl) <= tol && cur <= prev; detail += ` (tol ±${tol}, falling)`; break;
    case "recover_above": pass = cur > lvl && r.slice(Math.max(0, i - lb), i).some(v => v <= lvl); triggered = pass; detail += pass ? ` — recovered above ${lvl}` : ""; break;
    case "lose": pass = cur < lvl && r.slice(Math.max(0, i - lb), i).some(v => v >= lvl); triggered = pass; detail += pass ? ` — lost ${lvl}` : ""; break;
    case "in_range": pass = cur >= lvl && cur <= (cond.level2 ?? lvl); detail += ` in range ${lvl}–${cond.level2 ?? lvl}`; break;
    case "bull_divergence": case "bear_divergence": {
      const bull = cond.cond === "bull_divergence";
      const win = 40, pivs: { i: number; p: number; r: number }[] = [];
      for (let k = i - win; k <= i - 2; k++) {
        if (k < 2) continue;
        const isPiv = bull
          ? c[k]!.l <= c[k - 1]!.l && c[k]!.l <= c[k + 1]!.l && c[k]!.l <= c[k - 2]!.l && c[k]!.l <= c[k + 2]!.l
          : c[k]!.h >= c[k - 1]!.h && c[k]!.h >= c[k + 1]!.h && c[k]!.h >= c[k - 2]!.h && c[k]!.h >= c[k + 2]!.h;
        if (isPiv && Number.isFinite(r[k])) pivs.push({ i: k, p: bull ? c[k]!.l : c[k]!.h, r: r[k]! });
      }
      const a = pivs[pivs.length - 2], b2 = pivs[pivs.length - 1];
      pass = !!(a && b2 && (bull ? b2.p < a.p && b2.r > a.r : b2.p > a.p && b2.r < a.r));
      detail = pass ? `${bull ? "Bullish" : "Bearish"} divergence between last two price pivots` : "No divergence on recent pivots"; break;
    }
  }
  return { id: cond.id, label, tf: cond.tf, pass, triggered, detail };
}

function evalEma(cond: Extract<Cond, { kind: "ema" }>, data: TfData): CondVerdict {
  const label = `${cond.period} EMA — ${cond.cond.replace(/_/g, " ")}`;
  const c = data[cond.tf];
  if (!c || c.length < cond.period + 10) return { id: cond.id, label, tf: cond.tf, pass: false, triggered: false, detail: "INSUFFICIENT DATA" };
  const e = emaSeries(c.map(x => x.c), cond.period);
  const i = e.length - 1, cur = e[i]!, last = c[i]!;
  if (!Number.isFinite(cur)) return { id: cond.id, label, tf: cond.tf, pass: false, triggered: false, detail: "INSUFFICIENT DATA" };
  const lb = Math.max(1, cond.lookback);
  let pass = false, triggered = false, detail = `Close ${last.c.toFixed(2)} vs EMA ${cur.toFixed(2)}`;
  switch (cond.cond) {
    case "price_above": pass = last.c > cur; break;
    case "price_below": pass = last.c < cur; break;
    case "cross_above": for (let k = i - lb + 1; k <= i; k++) if (k > 0 && c[k - 1]!.c <= e[k - 1]! && c[k]!.c > e[k]!) { triggered = true; break; } pass = triggered; break;
    case "cross_below": for (let k = i - lb + 1; k <= i; k++) if (k > 0 && c[k - 1]!.c >= e[k - 1]! && c[k]!.c < e[k]!) { triggered = true; break; } pass = triggered; break;
    case "acts_support": pass = last.l <= cur * 1.005 && last.c > cur; detail = pass ? "Low tested EMA, close held above" : detail; break;
    case "acts_resistance": pass = last.h >= cur * 0.995 && last.c < cur; detail = pass ? "High tested EMA, close stayed below" : detail; break;
    case "reclaim": pass = last.c > cur && c.slice(Math.max(0, i - lb), i).some(x => x.c < cur); triggered = pass; break;
    case "reject": pass = last.c < cur && last.h >= cur * 0.995 && last.c < last.o; break;
    case "slope_rising": pass = Number.isFinite(e[i - 3]) && cur > e[i - 1]! && e[i - 1]! > e[i - 3]!; detail = `EMA slope ${pass ? "rising" : "not rising"}`; break;
    case "slope_falling": pass = Number.isFinite(e[i - 3]) && cur < e[i - 1]! && e[i - 1]! < e[i - 3]!; detail = `EMA slope ${pass ? "falling" : "not falling"}`; break;
  }
  return { id: cond.id, label, tf: cond.tf, pass, triggered, detail };
}

function evalConfluence(cond: Extract<Cond, { kind: "confluence" }>, data: TfData): CondVerdict {
  const label = `EMA confluence — ${cond.mode.replace(/_/g, " ")}`;
  const c = data[cond.tf];
  if (!c || c.length < 210) return { id: cond.id, label, tf: cond.tf, pass: false, triggered: false, detail: "INSUFFICIENT DATA" };
  const closes = c.map(x => x.c);
  const e20 = emaSeries(closes, 20), e50 = emaSeries(closes, 50), e200 = emaSeries(closes, 200);
  const i = closes.length - 1, p = closes[i]!, a = e20[i]!, b = e50[i]!, d = e200[i]!;
  if (![a, b, d].every(Number.isFinite)) return { id: cond.id, label, tf: cond.tf, pass: false, triggered: false, detail: "INSUFFICIENT DATA" };
  const m: Record<typeof cond.mode, boolean> = {
    price_above_20: p > a, price_above_50: p > b, price_above_200: p > d,
    "20_above_50": a > b, "50_above_200": b > d, stack_bull: a > b && b > d,
    price_below_20: p < a, price_below_50: p < b, price_below_200: p < d,
    "20_below_50": a < b, "50_below_200": b < d, stack_bear: a < b && b < d,
  };
  const pass = m[cond.mode];
  return { id: cond.id, label, tf: cond.tf, pass, triggered: false, detail: `Price ${p.toFixed(2)} · 20E ${a.toFixed(2)} · 50E ${b.toFixed(2)} · 200E ${d.toFixed(2)}` };
}

export function evalCond(cond: Cond, data: TfData): CondVerdict {
  if (cond.kind === "bb") return evalBand(cond, data);
  if (cond.kind === "rsi") return evalRsi(cond, data);
  if (cond.kind === "ema") return evalEma(cond, data);
  return evalConfluence(cond, data);
}

/** Evaluate a full config against per-timeframe candles. */
export function scanRbb(symbol: string, fno: boolean, isIndex: boolean, data: TfData, cfg: RbbConfig): RbbResult | null {
  const daily = data.daily;
  if (!daily || daily.length < 30) return null;
  const verdicts: CondVerdict[] = [];
  const groupPass: boolean[] = [];
  let anyTriggered = false;
  for (const g of cfg.groups) {
    const vs = g.conds.map(cd => evalCond(cd, data));
    verdicts.push(...vs);
    anyTriggered = anyTriggered || vs.some(v => v.triggered);
    groupPass.push(g.conds.length === 0 ? true : g.join === "AND" ? vs.every(v => v.pass) : vs.some(v => v.pass));
  }
  const matched = verdicts.filter(v => v.pass).length, total = verdicts.length;
  const allPass = groupPass.length > 0 && (cfg.groupJoin === "AND" ? groupPass.every(Boolean) : groupPass.some(Boolean));
  const insufficient = verdicts.filter(v => v.detail === "INSUFFICIENT DATA").map(v => `${v.label} (${RBB_TF_LABEL[v.tf]})`);

  // Optional band-distance filters on daily
  let filterOk = true;
  const dbb = data.daily && data.daily.length >= 30 ? bbAt(data.daily, 20, 2, "close") : null;
  if (dbb && Number.isFinite(dbb.mid[dbb.i])) {
    const close = daily[daily.length - 1]!.c, mid = dbb.mid[dbb.i]!, up = dbb.up[dbb.i]!, lo = dbb.lo[dbb.i]!, w = dbb.width[dbb.i]!;
    if (cfg.withinMidPct != null && Math.abs(close - mid) / mid * 100 > cfg.withinMidPct) filterOk = false;
    if (cfg.withinUpPct != null && Math.abs(close - up) / up * 100 > cfg.withinUpPct) filterOk = false;
    if (cfg.withinLoPct != null && Math.abs(close - lo) / lo * 100 > cfg.withinLoPct) filterOk = false;
    if (cfg.squeeze || cfg.expansion) {
      const widths = dbb.width.slice(-60).filter(Number.isFinite);
      const minW = Math.min(...widths), maxW = Math.max(...widths);
      if (cfg.squeeze && !(w <= minW * 1.15)) filterOk = false;
      if (cfg.expansion && !(w >= maxW * 0.85)) filterOk = false;
    }
  }

  const status: RbbResult["status"] =
    !filterOk ? "WATCHLIST"
    : allPass && anyTriggered ? "TRIGGERED"
    : allPass ? "FULL MATCH"
    : matched > 0 ? "PARTIAL MATCH"
    : "WATCHLIST";

  const rsi: RbbResult["rsi"] = {};
  for (const tf of RBB_TFS) {
    const c = data[tf];
    if (c && c.length >= 20) { const r = rsiSeries(c.map(x => x.c), 14); const v = r[r.length - 1]; if (Number.isFinite(v)) rsi[tf] = +v!.toFixed(1); }
  }
  const bb: RbbResult["bb"] = {};
  for (const tf of RBB_TFS) {
    const c = data[tf];
    if (c && c.length >= 30) {
      const b = bbAt(c, 20, 2, "close");
      if (Number.isFinite(b.mid[b.i])) {
        const close = c[c.length - 1]!.c;
        bb[tf] = {
          up: +b.up[b.i]!.toFixed(2), mid: +b.mid[b.i]!.toFixed(2), lo: +b.lo[b.i]!.toFixed(2), width: +b.width[b.i]!.toFixed(2),
          distUp: +(((close - b.up[b.i]!) / b.up[b.i]!) * 100).toFixed(2),
          distMid: +(((close - b.mid[b.i]!) / b.mid[b.i]!) * 100).toFixed(2),
          distLo: +(((close - b.lo[b.i]!) / b.lo[b.i]!) * 100).toFixed(2),
        };
      }
    }
  }
  const ema: RbbResult["ema"] = {};
  for (const tf of RBB_TFS) {
    const c = data[tf];
    if (c && c.length >= 210) {
      const cl = c.map(x => x.c), i = cl.length - 1;
      const a = emaSeries(cl, 20)[i]!, b2 = emaSeries(cl, 50)[i]!, d = emaSeries(cl, 200)[i]!;
      if ([a, b2, d].every(Number.isFinite)) ema[tf] = { e20: +a.toFixed(2), e50: +b2.toFixed(2), e200: +d.toFixed(2) };
    }
  }

  return {
    symbol, fno, isIndex, ltp: null, ltpChg: null, close: daily[daily.length - 1]!.c,
    status, verdicts, matched, total, score: total ? Math.round((matched / total) * 100) : 0,
    rsi, bb, ema, dataTime: daily[daily.length - 1]!.t, insufficient,
  };
}

/* ---------- Default preset configs ---------- */
let cid = 0;
const nid = () => `c${++cid}`;
export const bbCond = (band: "upper" | "middle" | "lower", cond: BandCondition, tf: RbbTf = "daily"): Cond =>
  ({ id: nid(), kind: "bb", band, cond, tf, period: 20, sd: 2, source: "close", tolPct: 1, lookback: 3 });
export const rsiCond = (cond: RsiCondition, level: number, tf: RbbTf = "daily"): Cond =>
  ({ id: nid(), kind: "rsi", cond, tf, period: 14, level, tol: 3, lookback: 3 });
export const emaCond = (cond: EmaCondition, period: 20 | 50 | 200, tf: RbbTf = "daily"): Cond =>
  ({ id: nid(), kind: "ema", cond, tf, period, lookback: 3 });

export const RBB_BULL_PRESET: RbbConfig = {
  groupJoin: "AND", showPartial: true,
  groups: [{
    id: "g1", label: "Bullish conditions", join: "AND",
    conds: [
      rsiCond("above", 60, "weekly"), rsiCond("above", 60, "daily"),
      bbCond("middle", "close_above", "daily"), bbCond("middle", "acts_support", "hourly"),
      emaCond("price_above", 50, "daily"), emaCond("price_above", 200, "weekly"),
    ],
  }],
};
export const RBB_BEAR_PRESET: RbbConfig = {
  groupJoin: "AND", showPartial: true,
  groups: [{
    id: "g1", label: "Bearish conditions", join: "AND",
    conds: [
      rsiCond("below", 40, "weekly"), rsiCond("below", 40, "daily"),
      bbCond("middle", "close_below", "daily"), bbCond("middle", "acts_resistance", "hourly"),
      emaCond("price_below", 50, "daily"), emaCond("price_below", 200, "weekly"),
    ],
  }],
};
