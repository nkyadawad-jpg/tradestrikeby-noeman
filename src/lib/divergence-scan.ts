import { rsiSeries, stochastic, macd, type Candle } from "./indicators";
import { errCandleEnd } from "./err-candles";

export const DIV_TFS = ["Weekly", "Daily", "4H"] as const;
export type DivTf = typeof DIV_TFS[number];
export const DIV_PAIRS = ["RSI vs Stochastic", "RSI vs Price", "RSI vs MACD", "MACD vs Price", "MACD vs RSI", "Stochastic vs Price", "Stochastic vs MACD"] as const;
export type DivPair = typeof DIV_PAIRS[number];
export type DivComponent = "Price" | "RSI (14)" | "Stochastic %K (14,3,3)" | "Stochastic %D (14,3,3)" | "MACD line (12,26,9)" | "MACD histogram (12,26,9)";
export type DivSettings = { pivot: number; minGap: number; maxGap: number; lookback: number; pricePct: number; oscillatorPoints: number; macdPricePct: number; developing: boolean; macd: "line" | "hist"; stochastic: "k" | "d" };
export const DIV_RECENT_BARS = 5;
export const DIV_DEFAULTS: DivSettings = { pivot: 3, minGap: 5, maxGap: 60, lookback: DIV_RECENT_BARS, pricePct: 0.1, oscillatorPoints: 1, macdPricePct: 0.02, developing: true, macd: "hist", stochastic: "k" };
export type DivIndicators = { rsi: number[]; k: number[]; d: number[]; line: number[]; hist: number[] };
export type DivAnchor = { t: number; price: number; first: number; second: number };
export type DivFinding = { id: string; label: DivPair; symbol: string; tf: DivTf; direction: "bull" | "bear"; type: "Regular" | "Hidden"; status: "Confirmed" | "Developing"; firstComponent: DivComponent; secondComponent: DivComponent; anchors: [DivAnchor, DivAnchor]; detectedAt: number; knownAt: number; magnitude: number; explanation: string; lastCandle: number };
export const divDuration = (tf: DivTf) => tf === "Weekly" ? 7 * 86400000 : tf === "Daily" ? 86400000 : 14400000;

/** Recheck retained snapshots by actual bar positions, never calendar duration. */
export function isRecentDivFinding(f: DivFinding, candles: Candle[]): boolean {
  return candles.filter(c => c.t <= f.lastCandle).slice(-DIV_RECENT_BARS).some(c => c.t === f.anchors[1].t);
}

export function divIndicators(c: Candle[]): DivIndicators {
  const closes = c.map(x => x.c), s = stochastic(c), m = macd(closes);
  return { rsi: rsiSeries(closes), k: s.k.map((x, i) => i < 15 ? NaN : x), d: s.d.map((x, i) => i < 17 ? NaN : x), line: m.line, hist: m.hist };
}

/** Strict, matched price pivots: oscillator values come from these exact candles. */
export function divPivots(c: Candle[], side: "low" | "high", p: number): number[] {
  const key = side === "low" ? "l" : "h", out: number[] = [];
  for (let i = p; i < c.length - p; i++) {
    const z = c[i]; if (!z) continue;
    const neighbors = c.slice(i - p, i + p + 1).filter((_, k) => k !== p);
    if (neighbors.every(n => side === "low" ? z[key] < n[key] : z[key] > n[key])) out.push(i);
  }
  return out;
}

/** Classification of two measurements at common lows/highs; thresholds use native units. */
export function classifyDiv(first: [number, number], second: [number, number], side: "low" | "high", minFirst: number, minSecond: number) {
  if (![...first, ...second].every(Number.isFinite)) return null;
  const a = first[1] - first[0], b = second[1] - second[0];
  if (Math.abs(a) <= minFirst || Math.abs(b) <= minSecond || a * b >= 0) return null;
  const regular = side === "low" ? a < 0 && b > 0 : a > 0 && b < 0;
  return { direction: side === "low" ? "bull" as const : "bear" as const, type: regular ? "Regular" as const : "Hidden" as const };
}

function components(pair: DivPair, s: DivSettings): [DivComponent, DivComponent] {
  const st: DivComponent = s.stochastic === "k" ? "Stochastic %K (14,3,3)" : "Stochastic %D (14,3,3)";
  const mc: DivComponent = s.macd === "line" ? "MACD line (12,26,9)" : "MACD histogram (12,26,9)";
  if (pair === "RSI vs Price") return ["Price", "RSI (14)"];
  if (pair === "MACD vs Price") return ["Price", mc];
  if (pair === "Stochastic vs Price") return ["Price", st];
  if (pair === "RSI vs Stochastic") return ["RSI (14)", st];
  if (pair === "Stochastic vs MACD") return [st, mc];
  return ["RSI (14)", mc]; // reverse label shares canonical evidence and event ID
}

export function detectDivergences(symbol: string, tf: DivTf, c: Candle[], pairs: DivPair[], s = DIV_DEFAULTS, now = Date.now(), supplied?: DivIndicators): DivFinding[] {
  // The pure engine also enforces causal completion, not just its transport caller.
  const cutoff = c.findIndex(z => errCandleEnd(z.t, divDuration(tf)) > now);
  if (cutoff >= 0) c = c.slice(0, cutoff);
  if (c.length < 60) return [];
  const ind = supplied ?? divIndicators(c), out: DivFinding[] = [], last = c.at(-1);
  if (!last) return [];
  const value = (component: DivComponent, i: number, side: "low" | "high") => component === "Price" ? c[i]?.[side === "low" ? "l" : "h"] : component.startsWith("RSI") ? ind.rsi[i] : component.startsWith("Stochastic %K") ? ind.k[i] : component.startsWith("Stochastic %D") ? ind.d[i] : component.startsWith("MACD line") ? ind.line[i] : ind.hist[i];
  const threshold = (component: DivComponent, price: number) => component === "Price" ? price * s.pricePct / 100 : component.startsWith("MACD") ? price * s.macdPricePct / 100 : s.oscillatorPoints;
  for (const side of ["low", "high"] as const) {
    const pivots = divPivots(c, side, s.pivot).filter(i => i >= 35);
    const b = pivots.at(-1), a = pivots.at(-2);
    const windows: { a: number; b: number; status: "Confirmed" | "Developing" }[] = [];
    if (a !== undefined && b !== undefined && c.length - b <= Math.min(s.lookback, DIV_RECENT_BARS)) windows.push({ a, b, status: "Confirmed" });
    if (s.developing && b !== undefined) {
      const start = Math.max(b + s.minGap, c.length - s.pivot), key = side === "low" ? "l" : "h";
      let rolling: number | undefined;
      for (let i = start; i < c.length; i++) {
        const z = c[i]; if (!z || i < s.pivot) continue;
        if (!c.slice(i - s.pivot, i).every(n => side === "low" ? z[key] < n[key] : z[key] > n[key])) continue;
        if (rolling === undefined || (side === "low" ? z[key] < (c[rolling]?.[key] ?? Infinity) : z[key] > (c[rolling]?.[key] ?? -Infinity))) rolling = i;
      }
      if (rolling !== undefined) windows.push({ a: b, b: rolling, status: "Developing" });
    }
    for (const w of windows) {
      if (c.length - w.b > Math.min(s.lookback, DIV_RECENT_BARS)) continue;
      if (w.b - w.a < s.minGap || w.b - w.a > s.maxGap) continue;
      const ca = c[w.a], cb = c[w.b], confirmation = c[w.status === "Confirmed" ? w.b + s.pivot : c.length - 1];
      if (!ca || !cb || !confirmation) continue;
      for (const label of pairs) {
        const [firstComponent, secondComponent] = components(label, s);
        const fa = value(firstComponent, w.a, side), fb = value(firstComponent, w.b, side), sa = value(secondComponent, w.a, side), sb = value(secondComponent, w.b, side);
        if (fa === undefined || fb === undefined || sa === undefined || sb === undefined) continue;
        const minA = threshold(firstComponent, ca.c), minB = threshold(secondComponent, ca.c);
        const result = classifyDiv([fa, fb], [sa, sb], side, minA, minB); if (!result) continue;
        const anchors: [DivAnchor, DivAnchor] = [{ t: ca.t, price: ca[side === "low" ? "l" : "h"], first: fa, second: sa }, { t: cb.t, price: cb[side === "low" ? "l" : "h"], first: fb, second: sb }];
        const canonical = label === "MACD vs RSI" ? "RSI vs MACD" : label;
        const id = `${symbol}|${tf}|${canonical}|${s.macd}|${s.stochastic}|${s.pivot}|${ca.t}|${cb.t}|${result.direction}|${result.type}`;
        const rising = (x: number, y: number) => y > x ? "rises" : "falls";
        const reverse = label === "MACD vs RSI", reportedFirst = reverse ? secondComponent : firstComponent, reportedSecond = reverse ? firstComponent : secondComponent;
        const reportedAnchors: [DivAnchor, DivAnchor] = reverse ? [{ ...anchors[0], first: sa, second: fa }, { ...anchors[1], first: sb, second: fb }] : anchors;
        out.push({ id, label, symbol, tf, ...result, status: w.status, firstComponent: reportedFirst, secondComponent: reportedSecond, anchors: reportedAnchors, detectedAt: now, knownAt: errCandleEnd(confirmation.t, divDuration(tf)), magnitude: Math.min(100, Math.round((Math.abs(fb - fa) / Math.max(minA, 1e-8) + Math.abs(sb - sa) / Math.max(minB, 1e-8)) * 5)), lastCandle: last.t,
          explanation: `${reportedFirst} ${rising(reverse ? sa : fa, reverse ? sb : fb)} ${(reverse ? sa : fa).toFixed(3)} → ${(reverse ? sb : fb).toFixed(3)} while ${reportedSecond} ${rising(reverse ? fa : sa, reverse ? fb : sb)} ${(reverse ? fa : sa).toFixed(3)} → ${(reverse ? fb : sb).toFixed(3)}, at the same two price swing ${side === "low" ? "lows" : "highs"}. ${w.status === "Confirmed" ? `The second pivot has ${s.pivot} completed right-side candles.` : "The second swing has not completed its right-side confirmation and can disappear."} ${firstComponent !== "Price" ? "Oscillator-pair classification uses the canonical first measurement (RSI for RSI/MACD) as reference, not a price reversal claim." : result.type === "Hidden" ? "Hidden divergence is a continuation observation, not proof of reversal." : "Divergence is not an entry or guaranteed reversal."}` });
      }
    }
  }
  return out;
}

export type DivHistoryEvent = { finding: DivFinding; firstSeen: number; observations: { at: number; status: "Confirmed" | "Developing" | "Not observed"; evidence: DivFinding }[] };
/** Append-only observations. Confirmed evidence is never overwritten; absent provisional events remain auditable. */
export function mergeDivHistory(old: DivHistoryEvent[], findings: DivFinding[], evaluated: { symbol: string; tf: DivTf }[], at: number): DivHistoryEvent[] {
  const map = new Map(old.map(e => [e.finding.id, { ...e, observations: [...e.observations] }]));
  const current = new Map(findings.map(f => [f.id, f]));
  for (const f of current.values()) {
    const prior = map.get(f.id);
    if (!prior) map.set(f.id, { finding: { ...f }, firstSeen: at, observations: [{ at, status: f.status, evidence: { ...f } }] });
    else if (prior.observations.at(-1)?.status !== f.status) prior.observations.push({ at, status: f.status, evidence: { ...f } });
  }
  for (const e of map.values()) if (!current.has(e.finding.id) && evaluated.some(x => x.symbol === e.finding.symbol && x.tf === e.finding.tf) && e.observations.at(-1)?.status === "Developing") e.observations.push({ at, status: "Not observed", evidence: e.observations.at(-1)?.evidence ?? e.finding });
  return [...map.values()].sort((a, b) => b.firstSeen - a.firstSeen);
}