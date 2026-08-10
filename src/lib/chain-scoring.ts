/** Pure helpers for reading, scoring and planning option-chain setups. Client-safe. */

export type StrikeRow = {
  strike: number;
  callLtp: number | null;
  callIv: number | null;
  callOi: number | null;
  callOiChg: number | null;
  putLtp: number | null;
  putIv: number | null;
  putOi: number | null;
  putOiChg: number | null;
};

export type Buildup = "long" | "short" | "unwinding" | "unclear";

/** One option chain screenshot, parsed. */
export type ChainRead = {
  underlying: string;
  expiry: string; // YYYY-MM-DD when readable, else the raw label
  expiryLabel: string;
  spot: number | null;
  atmStrike: number | null;
  atmCallIv: number | null;
  atmPutIv: number | null;
  pcr: number | null;
  maxPain: number | null;
  lotSize: number | null;
  callBuildup: Buildup;
  putBuildup: Buildup;
  heaviestCallOiStrike: number | null;
  heaviestPutOiStrike: number | null;
  strikes: StrikeRow[];
  warnings: string[];
};

export type ChainScore = {
  score: number; // 0-100
  direction: "call" | "put" | "none";
  notes: string[];
};

export type OptionPlan = {
  action: "BUY CALL" | "BUY PUT";
  strike: number | null;
  premiumEntry: number | null;
  premiumTarget: number | null;
  premiumStop: number | null;
  iv: number | null;
  lotSize: number | null;
  holdingDays: number | null;
  targetDate: string;
  confidence: number | null;
};

/** A stock in the scan: near-month chain, optional next-month chain, optional technicals. */
export type ScanRow = {
  symbol: string;
  near: ChainRead | null;
  far: ChainRead | null;
  chain: ChainScore;
  plan: OptionPlan | null;
  techScore: number | null; // 0-100
  techBias: "long" | "short" | "neutral" | null;
  combined: number; // 0-100
};

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function buildupPoints(b: Buildup, bullishWhenLong: boolean): number {
  if (b === "long") return bullishWhenLong ? 1 : -1;
  if (b === "short") return bullishWhenLong ? -1 : 1;
  if (b === "unwinding") return bullishWhenLong ? -0.5 : 0.5;
  return 0;
}

/**
 * Merge near-month (and, when present, next-month) chain metrics into a single
 * directional conviction score for a BUY-ONLY option trade.
 */
export function scoreChain(near: ChainRead | null, far: ChainRead | null): ChainScore {
  if (!near) return { score: 0, direction: "none", notes: ["No current-month chain read"] };

  const notes: string[] = [];
  let bias = 0; // negative = puts, positive = calls
  let quality = 0; // conviction / tradability

  // Put-call ratio: heavy put writing is supportive, heavy call writing is a drag.
  const pcr = num(near.pcr);
  if (pcr !== null) {
    if (pcr >= 1.3) { bias += 1.5; notes.push(`PCR ${pcr} — put writers in control (bullish)`); }
    else if (pcr >= 1.05) { bias += 0.7; notes.push(`PCR ${pcr} — mildly bullish`); }
    else if (pcr <= 0.7) { bias -= 1.5; notes.push(`PCR ${pcr} — call writers in control (bearish)`); }
    else if (pcr <= 0.95) { bias -= 0.7; notes.push(`PCR ${pcr} — mildly bearish`); }
    else notes.push(`PCR ${pcr} — balanced`);
    quality += 1;
  }

  // Open-interest buildup on both sides.
  const callPts = buildupPoints(near.callBuildup, true);
  const putPts = buildupPoints(near.putBuildup, false);
  if (near.callBuildup !== "unclear") {
    notes.push(`Call OI ${near.callBuildup} buildup`);
    quality += 0.75;
  }
  if (near.putBuildup !== "unclear") {
    notes.push(`Put OI ${near.putBuildup} buildup`);
    quality += 0.75;
  }
  bias += callPts + putPts;

  // Max pain pull: price tends to drift toward max pain into expiry.
  const spot = num(near.spot);
  const maxPain = num(near.maxPain);
  if (spot !== null && maxPain !== null && spot > 0) {
    const gapPct = ((maxPain - spot) / spot) * 100;
    if (Math.abs(gapPct) >= 1) {
      bias += gapPct > 0 ? 0.8 : -0.8;
      notes.push(`Max pain ${maxPain} is ${gapPct > 0 ? "above" : "below"} spot by ${Math.abs(+gapPct.toFixed(1))}%`);
    } else {
      notes.push(`Spot is pinned near max pain ${maxPain}`);
      quality -= 0.5;
    }
    quality += 0.75;
  }

  // OI walls: the nearest heavy wall caps the move.
  if (spot !== null) {
    const callWall = num(near.heaviestCallOiStrike);
    const putWall = num(near.heaviestPutOiStrike);
    if (callWall !== null && putWall !== null) {
      const upRoom = callWall - spot;
      const downRoom = spot - putWall;
      if (upRoom > downRoom * 1.2) { bias += 0.6; notes.push(`More room to the call wall ${callWall} than the put wall ${putWall}`); }
      else if (downRoom > upRoom * 1.2) { bias -= 0.6; notes.push(`More room to the put wall ${putWall} than the call wall ${callWall}`); }
      quality += 0.5;
    }
  }

  // IV level: option buyers want cheap premium.
  const atmIv = num(near.atmCallIv) ?? num(near.atmPutIv);
  if (atmIv !== null) {
    if (atmIv <= 25) { quality += 1; notes.push(`ATM IV ${atmIv}% — cheap premium for buyers`); }
    else if (atmIv <= 40) { quality += 0.4; notes.push(`ATM IV ${atmIv}% — fair premium`); }
    else { quality -= 1; notes.push(`ATM IV ${atmIv}% — expensive premium, theta risk`); }
  }

  // IV skew: pricier calls than puts means demand for upside.
  const cIv = num(near.atmCallIv), pIv = num(near.atmPutIv);
  if (cIv !== null && pIv !== null && Math.abs(cIv - pIv) >= 2) {
    bias += cIv > pIv ? 0.5 : -0.5;
    notes.push(`IV skew favours ${cIv > pIv ? "calls" : "puts"} (${cIv}% vs ${pIv}%)`);
  }

  // Next-month confirmation: agreement across expiries means the move has legs.
  if (far) {
    const farPcr = num(far.pcr);
    if (pcr !== null && farPcr !== null) {
      const agree = (pcr - 1) * (farPcr - 1) > 0;
      if (agree) { quality += 1.25; notes.push(`Next month agrees (PCR ${farPcr}) — positional legs`); }
      else { quality -= 0.75; notes.push(`Next month disagrees (PCR ${farPcr}) — treat as short-term only`); }
    }
    const farIv = num(far.atmCallIv) ?? num(far.atmPutIv);
    if (atmIv !== null && farIv !== null) {
      if (farIv > atmIv + 3) notes.push(`Next-month IV richer (${farIv}% vs ${atmIv}%) — event expected later`);
      else if (atmIv > farIv + 3) notes.push(`Current-month IV richer (${atmIv}% vs ${farIv}%) — prefer next month for holding`);
    }
    quality += 0.5;
  } else {
    notes.push("No next-month chain — add it for rollover confirmation");
  }

  const direction: ChainScore["direction"] = bias >= 0.9 ? "call" : bias <= -0.9 ? "put" : "none";
  // Conviction = strength of the directional bias, scaled by data quality.
  const strength = clamp((Math.abs(bias) / 4.5) * 100);
  const qualityFactor = clamp(50 + quality * 9, 30, 100) / 100;
  const score = Math.round(clamp(strength * qualityFactor));

  return { score: direction === "none" ? Math.round(score * 0.5) : score, direction, notes };
}

function addTradingDays(from: Date, days: number): Date {
  const d = new Date(from);
  let left = days;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    const wd = d.getDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d;
}

/** Trading days between today and the expiry, floored at 1. */
function daysToExpiry(expiry: string): number | null {
  const t = Date.parse(expiry);
  if (Number.isNaN(t)) return null;
  const ms = t - Date.now();
  if (ms <= 0) return null;
  return Math.max(1, Math.round((ms / 86_400_000) * (5 / 7)));
}

/**
 * Pick the strike and premium levels for a buy-only trade at the requested
 * reward:risk. Prefers ATM, stepping one strike OTM when OI is healthier there.
 */
export function buildPlan(read: ChainRead | null, direction: "call" | "put", rrTarget: number): OptionPlan | null {
  if (!read) return null;
  const isCall = direction === "call";
  const spot = num(read.spot);
  const rows = read.strikes.filter(r => Number.isFinite(r.strike));
  if (rows.length === 0 && read.atmStrike === null) return null;

  const sorted = [...rows].sort((a, b) => a.strike - b.strike);
  let chosen: StrikeRow | undefined;
  if (spot !== null && sorted.length > 0) {
    const atmIdx = sorted.reduce((best, r, i) => (Math.abs(r.strike - spot) < Math.abs(sorted[best]!.strike - spot) ? i : best), 0);
    const otmIdx = isCall ? Math.min(atmIdx + 1, sorted.length - 1) : Math.max(atmIdx - 1, 0);
    const atm = sorted[atmIdx]!;
    const otm = sorted[otmIdx]!;
    const oi = (r: StrikeRow) => (isCall ? num(r.callOi) : num(r.putOi)) ?? 0;
    const ltp = (r: StrikeRow) => (isCall ? num(r.callLtp) : num(r.putLtp));
    chosen = ltp(atm) !== null && oi(atm) >= oi(otm) * 0.8 ? atm : ltp(otm) !== null ? otm : atm;
  } else {
    chosen = sorted[0];
  }

  const entry = chosen ? (isCall ? num(chosen.callLtp) : num(chosen.putLtp)) : null;
  const iv = chosen ? (isCall ? num(chosen.callIv) : num(chosen.putIv)) : (isCall ? num(read.atmCallIv) : num(read.atmPutIv));

  // Buyers risk a fixed slice of premium; the target follows the chosen R:R.
  const riskFrac = 0.3;
  const stop = entry !== null ? +(entry * (1 - riskFrac)).toFixed(2) : null;
  const target = entry !== null ? +(entry * (1 + riskFrac * rrTarget)).toFixed(2) : null;

  const dte = daysToExpiry(read.expiry);
  // Higher R:R needs more time; never plan past expiry.
  const wanted = Math.max(2, Math.round(rrTarget * 3));
  const holdingDays = dte === null ? wanted : Math.max(1, Math.min(wanted, dte - 1 || 1));
  const targetDate = addTradingDays(new Date(), holdingDays).toISOString().slice(0, 10);

  // Confidence: shrinks with the required move, expensive IV and a tight window.
  let conf = 55;
  if (iv !== null) conf += iv <= 25 ? 8 : iv >= 45 ? -12 : 0;
  conf -= Math.max(0, (rrTarget - 2) * 7);
  if (dte !== null && holdingDays >= dte - 1) conf -= 8;

  return {
    action: isCall ? "BUY CALL" : "BUY PUT",
    strike: chosen?.strike ?? num(read.atmStrike),
    premiumEntry: entry,
    premiumTarget: target,
    premiumStop: stop,
    iv,
    lotSize: num(read.lotSize),
    holdingDays,
    targetDate,
    confidence: Math.round(clamp(conf, 10, 85)),
  };
}

/** Combine chain conviction with the technical read, when the stock has been screened. */
export function combineScores(chain: number, tech: number | null): number {
  if (tech === null) return Math.round(chain * 0.8);
  return Math.round(chain * 0.6 + tech * 0.4);
}

/** Build the ranked scan rows from parsed chains, grouped per symbol. */
export function buildScanRows(
  reads: ChainRead[],
  tech: Record<string, { score: number; bias: "long" | "short" | "neutral" }>,
  rrTarget: number,
): ScanRow[] {
  const bySymbol = new Map<string, ChainRead[]>();
  for (const r of reads) {
    const key = r.underlying.toUpperCase();
    bySymbol.set(key, [...(bySymbol.get(key) ?? []), r]);
  }

  const rows: ScanRow[] = [];
  for (const [symbol, list] of bySymbol) {
    const ordered = [...list].sort((a, b) => (Date.parse(a.expiry) || 0) - (Date.parse(b.expiry) || 0));
    const near = ordered[0] ?? null;
    const far = ordered[1] ?? null;
    const chain = scoreChain(near, far);
    const t = tech[symbol] ?? null;
    // With no chain direction, fall back to the technical bias when there is one.
    const dir = chain.direction !== "none"
      ? chain.direction
      : t && t.bias !== "neutral"
        ? (t.bias === "long" ? "call" : "put")
        : null;
    // Prefer next month for the plan when the near expiry is nearly done.
    const planSource = near && (daysToExpiry(near.expiry) ?? 30) <= 4 && far ? far : near;
    rows.push({
      symbol,
      near,
      far,
      chain,
      plan: dir ? buildPlan(planSource, dir, rrTarget) : null,
      techScore: t?.score ?? null,
      techBias: t?.bias ?? null,
      combined: combineScores(chain.score, t?.score ?? null),
    });
  }
  return rows.sort((a, b) => b.combined - a.combined);
}
