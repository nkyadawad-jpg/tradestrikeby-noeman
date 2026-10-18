import { describe, expect, it } from "vitest";
import type { Candle } from "./indicators";
import { classifyDiv, detectDivergences, divIndicators, divPivots, isRecentDivFinding, mergeDivHistory, DIV_DEFAULTS, DIV_PAIRS, type DivIndicators, type DivFinding } from "./divergence-scan";
import { prepareDivSeries } from "./divergence-data";

const DAY = 86400000, IST = 19800000, start = Date.UTC(2026, 0, 1) - IST;
const fixture = (): Candle[] => Array.from({ length: 90 }, (_, i) => ({ t: start + i * DAY, o: 110, h: 115, l: i === 55 ? 100 : i === 75 ? 95 : 105, c: 110, v: 1000 }));
const fakeIndicators = (c: Candle[], first = 30, second = 40): DivIndicators => {
  const rsi = c.map((_, i) => i === 55 ? first : i === 75 ? second : 50);
  const opposite = c.map((_, i) => i === 55 ? 60 : i === 75 ? 40 : 50);
  return { rsi, k: [...opposite], d: [...opposite], line: [...opposite], hist: [...opposite] };
};
const scan = (c = fixture().slice(0, 79), ind = fakeIndicators(c), pairs = [...DIV_PAIRS]) => detectDivergences("TEST", "Daily", c, pairs, DIV_DEFAULTS, start + 100 * DAY, ind);

describe("Divergence rules", () => {
  it("regular bullish is lower reference low and higher comparison low", () => expect(classifyDiv([100, 95], [30, 40], "low", .1, 1)).toEqual({ direction: "bull", type: "Regular" }));
  it("regular bearish is higher reference high and lower comparison high", () => expect(classifyDiv([100, 110], [70, 60], "high", .1, 1)).toEqual({ direction: "bear", type: "Regular" }));
  it("hidden bullish is higher reference low and lower comparison low", () => expect(classifyDiv([100, 110], [40, 30], "low", .1, 1)).toEqual({ direction: "bull", type: "Hidden" }));
  it("hidden bearish is lower reference high and higher comparison high", () => expect(classifyDiv([110, 100], [60, 70], "high", .1, 1)).toEqual({ direction: "bear", type: "Hidden" }));
  it("missing measurements and insignificant changes never qualify", () => {
    expect(classifyDiv([100, 99.99], [30, 40], "low", .1, 1)).toBeNull();
    expect(classifyDiv([100, 90], [NaN, 40], "low", .1, 1)).toBeNull();
    expect(classifyDiv([100, 90], [40, 30], "low", .1, 1)).toBeNull();
  });
  for (const pair of DIV_PAIRS) it(`supports independent comparison ${pair}`, () => {
    const c = fixture().slice(0, 79), ind = fakeIndicators(c);
    if (pair === "MACD vs Price") { ind.hist[55] = 1; ind.hist[75] = 2; }
    if (pair === "Stochastic vs Price") { ind.k[55] = 30; ind.k[75] = 40; }
    if (pair === "Stochastic vs MACD") { ind.k[55] = 30; ind.k[75] = 40; }
    const found = scan(c, ind, [pair]);
    expect(found).toHaveLength(1); expect(found[0]?.label).toBe(pair);
    expect(found[0]?.anchors.map(a => a.t)).toEqual([c[55]?.t, c[75]?.t]);
  });
  it("reverse RSI/MACD labels share event and direction but expose correctly ordered values", () => {
    const rows = scan(fixture().slice(0, 79), fakeIndicators(fixture()), ["RSI vs MACD", "MACD vs RSI"]);
    expect(rows).toHaveLength(2); expect(new Set(rows.map(x => x.id)).size).toBe(1);
    expect(rows[0]?.direction).toBe(rows[1]?.direction);
    expect(rows[1]?.firstComponent).toBe("MACD histogram (12,26,9)");
    expect(rows[1]?.anchors[0].first).toBe(rows[0]?.anchors[0].second);
  });
  it("confirmation needs three completed right-side candles and never backdates discovery", () => {
    const c = fixture(), now = start + 100 * DAY;
    expect(divPivots(c.slice(0, 78), "low", 3)).toEqual([55]);
    expect(divPivots(c.slice(0, 79), "low", 3)).toEqual([55, 75]);
    const rows = detectDivergences("TEST", "Daily", c.slice(0, 79), ["RSI vs Price"], DIV_DEFAULTS, now, fakeIndicators(c));
    expect(rows[0]?.status).toBe("Confirmed"); expect(rows[0]?.detectedAt).toBe(now);
    expect(rows[0]?.knownAt).toBe(start + 78 * DAY + 55800000);
  });
  it("developing unconfirmed swing is separate and has no future confirmable timestamp", () => {
    const c = fixture().slice(0, 76), rows = detectDivergences("TEST", "Daily", c, ["RSI vs Price"], DIV_DEFAULTS, start + 76 * DAY, fakeIndicators(c));
    expect(rows).toHaveLength(1); expect(rows[0]?.status).toBe("Developing"); expect(rows[0]?.knownAt).toBeLessThan(start + 76 * DAY);
  });
  it("future append cannot change the historical prefix result", () => {
    const c = fixture(), ind = fakeIndicators(c), prefix = c.slice(0, 79);
    const before = detectDivergences("TEST", "Daily", prefix, ["RSI vs Price"], DIV_DEFAULTS, start + 80 * DAY, ind);
    const appended = [...c, ...fixture().map(z => ({ ...z, t: z.t + 100 * DAY, l: z.l / 2 }))];
    const after = detectDivergences("TEST", "Daily", appended, ["RSI vs Price"], DIV_DEFAULTS, start + 79 * DAY, ind);
    const atSameCutoff = detectDivergences("TEST", "Daily", prefix, ["RSI vs Price"], DIV_DEFAULTS, start + 79 * DAY, ind);
    expect(atSameCutoff).toEqual(after); expect(before).toHaveLength(1);
  });
  it("MACD line and Stochastic D are explicitly identifiable", () => {
    const rows = detectDivergences("TEST", "Weekly", fixture().slice(0, 79), ["RSI vs MACD", "RSI vs Stochastic"], { ...DIV_DEFAULTS, macd: "line", stochastic: "d" }, start + 100 * DAY, fakeIndicators(fixture()));
    expect(rows.map(x => x.secondComponent)).toEqual(["MACD line (12,26,9)", "Stochastic %D (14,3,3)"]);
    expect(rows.every(x => x.tf === "Weekly")).toBe(true);
  });
  it("standard indicators initialize only after warmup; test fixtures never go to UI", () => {
    const c = Array.from({ length: 70 }, (_, i) => ({ t: start + i * DAY, o: i + 100, h: i + 101, l: i + 99, c: i + 100, v: 100 })), ind = divIndicators(c);
    expect(ind.rsi[30]).toBe(100); expect(ind.line[50]).toBeCloseTo(7); expect(ind.hist[50]).toBeCloseTo(0);
    expect(Number.isNaN(ind.k[14])).toBe(true); expect(ind.k[30]).toBeCloseTo(14 / 15 * 100);
  });
  it("history deduplicates rescan, retains first detection, appends lifecycle without mutating evidence", () => {
    const base = scan(fixture().slice(0, 79), fakeIndicators(fixture()), ["RSI vs Price"])[0]; if (!base) throw new Error("Fixture must produce an event");
    const provisional: DivFinding = { ...base, status: "Developing" }, old = mergeDivHistory([], [provisional], [], 100);
    const repeated = mergeDivHistory(old, [{ ...provisional, detectedAt: 200 }], [], 200);
    expect(repeated[0]?.firstSeen).toBe(100); expect(repeated[0]?.observations).toHaveLength(1);
    const confirmed = mergeDivHistory(repeated, [base], [], 300);
    expect(confirmed[0]?.observations.map(x => x.status)).toEqual(["Developing", "Confirmed"]);
    expect(old[0]?.observations).toHaveLength(1); expect(confirmed[0]?.finding.status).toBe("Developing");
    const disappeared = mergeDivHistory(old, [], [{ symbol: "TEST", tf: "Daily" }], 400);
    expect(disappeared[0]?.observations.at(-1)?.status).toBe("Not observed");
    expect(mergeDivHistory(old, [], [], 400)[0]?.observations).toHaveLength(1);
  });
});

describe("Five-bar divergence recency", () => {
  for (const tf of ["Weekly", "Daily", "4H"] as const) it(`${tf} includes the fifth latest swing but excludes the sixth without older fallback`, () => {
    const step = tf === "Weekly" ? 7 * DAY : tf === "Daily" ? DAY : 3600000;
    const c = fixture().map((z, i) => ({ ...z, t: start + i * step }));
    const ind = fakeIndicators(c), now = start + 1000 * DAY;
    const find = (n: number) => detectDivergences("TEST", tf, c.slice(0, n), ["RSI vs Price"], { ...DIV_DEFAULTS, lookback: 30 }, now, ind);
    expect(find(80)).toHaveLength(1);
    expect(find(80)[0]?.anchors[1].t).toBe(c[75]?.t);
    expect(find(81)).toHaveLength(0);
    expect(find(90)).toHaveLength(0);
  });
  it("includes a developing divergence on the latest completed bar", () => {
    const c = fixture().slice(0, 76), rows = scan(c, fakeIndicators(c), ["RSI vs Price"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.anchors[1].t).toBe(c.at(-1)?.t);
    expect(rows[0]?.status).toBe("Developing");
  });
  it("filters older retained findings by bar position without deleting history", () => {
    const f = scan(undefined, undefined, ["RSI vs Price"])[0];
    if (!f) throw new Error("Fixture must produce an event");
    expect(isRecentDivFinding({ ...f, lastCandle: fixture()[79]?.t ?? 0 }, fixture())).toBe(true);
    expect(isRecentDivFinding({ ...f, lastCandle: fixture()[80]?.t ?? 0 }, fixture())).toBe(false);
    expect(isRecentDivFinding(f, [])).toBe(false);
    expect(mergeDivHistory([], [f], [], 100)[0]?.finding).toEqual(f);
  });
});

describe("Fixed timeframe session aggregation", () => {
  const monday = Date.UTC(2026, 9, 12) - IST;
  const d = Array.from({ length: 5 }, (_, i): Candle => ({ t: monday + i * DAY, o: 100 + i, h: 106 + i, l: 95 + i, c: 101 + i, v: 100 }));
  const hourly = Array.from({ length: 7 }, (_, i): Candle => ({ t: monday + 33300000 + i * 3600000, o: 100 + i, h: 110 + i, l: 95 + i, c: 101 + i, v: 10 }));
  it("automatically returns Weekly, Daily and session-anchored 4H with shorter final bucket", () => {
    const r = prepareDivSeries(d, hourly, monday + 5 * DAY);
    expect(Object.keys(r.series).sort()).toEqual(["4H", "Daily", "Weekly"]);
    expect(r.series.Weekly).toEqual([{ t: monday, o: 100, h: 110, l: 95, c: 105, v: 500 }]);
    expect(r.series["4H"].map(x => [x.t, x.o, x.c, x.v])).toEqual([[monday + 33300000, 100, 104, 40], [monday + 47700000, 104, 107, 30]]);
  });
  it("does not expose unfinished week or incomplete 4H bucket as confirmed", () => {
    const r = prepareDivSeries(d, hourly, monday + 45000000);
    expect(r.series.Weekly).toHaveLength(0); expect(r.series["4H"]).toHaveLength(0); expect(r.series.Daily).toHaveLength(0);
  });
  it("missing hourly candle drops its bucket and produces a diagnostic", () => {
    const r = prepareDivSeries(d, hourly.filter((_, i) => i !== 2), monday + 5 * DAY);
    expect(r.series["4H"]).toHaveLength(1); expect(r.issues.some(x => x.includes("incomplete session buckets"))).toBe(true);
  });
});