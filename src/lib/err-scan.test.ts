import { describe, it, expect } from "vitest";
import { analyzeErr, buildCtx, evaluate, lifecycle, pivots, wilson } from "./err-scan";
import { errCandleEnd, errCompleted } from "./err-candles";
import { armErrTrigger, emptyErrTrigger, stepErrTrigger } from "./err-trigger";
import type { Candle } from "./indicators";
const D = 86400_000;
function series(n: number, f: (i: number) => number, vol = 1000): Candle[] {
  return Array.from({ length: n }, (_, i) => { const c = f(i), o = f(i - 1); return { t: i * D, o, h: Math.max(o, c) * 1.005, l: Math.min(o, c) * 0.995, c, v: vol }; });
}
const wave = (i: number) => 200 - i * 0.4 + 8 * Math.sin(i / 4);
describe("early reversal radar", () => {
  it("is non-repainting: evaluation at bar i ignores later candles", () => {
    const c = series(260, wave), i = 200;
    const a = evaluate(buildCtx(c, [], D, 7 * D), i, "BULL"), b = evaluate(buildCtx(c.slice(0, i + 1), [], D, 7 * D), i, "BULL");
    expect(a.score).toBe(b.score); expect(a.trigger).toBe(b.trigger);
  });
  it("pivots need k bars on both sides", () => {
    const c = series(50, wave); expect(pivots(c, 3).every(p => p.i <= 46)).toBe(true);
  });
  it("marks missing volume and HTF as unavailable, not favourable", () => {
    const r = analyzeErr("X", "Index", "Daily", "Weekly", series(260, wave, 0), [], D, 7 * D, 260 * D);
    if (!r) throw new Error("Expected sufficient history");
    expect(r.volumeAvailable).toBe(false); expect(r.completeness).toBeLessThan(100);
    expect(r.bull.components.find(c => c.key === "mtf")?.points).toBe(0);
    expect(r.bull.score).toBeLessThanOrEqual(100);
  });
  it("wilson interval bounds", () => { const [l, h] = wilson(5, 10); expect(l).toBeLessThan(50); expect(h).toBeGreaterThan(50); });
  it("does not turn a supporting score without divergence into a warning", () => {
    const x = buildCtx(series(260, i => 400 - i), [], D, 7 * D);
    x.cfg = { ...x.cfg, bands: { warn: 1, watch: 2, high: 3 } };
    expect(evaluate(x, 259, "BULL").score).toBeGreaterThan(1);
    expect(lifecycle(x, 259, "BULL").stage).toBe("NONE");
  });
  it("lower-timeframe pivots require two completed right candles and a lower high", () => {
    const highs = [10, 11, 15, 11, 10, 11, 13, 11, 10];
    const c = highs.map((h, i) => ({ t: i * 60_000, o: 8, h, l: 7, c: 9, v: 100 }));
    expect(armErrTrigger(c, 60_000, 8 * 60_000, true, emptyErrTrigger()).level).toBeNull();
    const armed = armErrTrigger(c, 60_000, 9 * 60_000, true, emptyErrTrigger());
    expect(armed.level).toBe(13);
    expect(armErrTrigger([...c, { ...c[0], t: 10 * 60_000, o: 8, h: 100, l: 7, c: 9, v: 100 }], 60_000, 9 * 60_000, true, armed).level).toBe(13);
  });
  it("first meaningful price break triggers before EMA and never means trend confirmed", () => {
    const armed = { ...emptyErrTrigger(), level: 110, armedAt: 60_000, pivotTime: 0 };
    const c = { t: 60_000, o: 109, h: 112, l: 108, c: 111, v: 100 };
    const triggered = stepErrTrigger(armed, c, 60_000, true, 95, true);
    expect(triggered.triggeredAt).toBe(120_000);
    expect(triggered.beforeEma).toBe(true);
    expect(triggered.held).toBe(false);
    expect(stepErrTrigger(triggered, { ...c, t: 120_000 }, 60_000, true, 95, false).held).toBe(true);
  });
  it("invalidation remains frozen and blocks later triggers", () => {
    const armed = { ...emptyErrTrigger(), level: 110, armedAt: 60_000 };
    const failed = stepErrTrigger(armed, { t: 60_000, o: 96, h: 97, l: 93, c: 94, v: 100 }, 60_000, true, 95, true);
    expect(failed.invalidatedAt).toBe(120_000);
    expect(stepErrTrigger(failed, { t: 120_000, o: 111, h: 113, l: 110, c: 112, v: 100 }, 60_000, true, 95, true).triggeredAt).toBeNull();
  });
  it("weekly context stays unavailable until Friday 15:30 IST", () => {
    const monday = Date.parse("2026-10-12T00:00:00+05:30");
    const candle = { t: monday, o: 100, h: 110, l: 90, c: 105, v: 100 };
    expect(errCandleEnd(monday, 7 * D)).toBe(Date.parse("2026-10-16T15:30:00+05:30"));
    expect(errCompleted([candle], 7 * D, Date.parse("2026-10-16T15:29:00+05:30"))).toHaveLength(0);
    expect(errCompleted([candle], 7 * D, Date.parse("2026-10-16T15:30:00+05:30"))).toHaveLength(1);
  });
  it("bearish lower swing break mirrors the bullish pre-EMA trigger", () => {
    const armed = { ...emptyErrTrigger(), level: 110, armedAt: 60_000 };
    const result = stepErrTrigger(armed, { t: 60_000, o: 111, h: 112, l: 108, c: 109, v: 100 }, 60_000, false, 125, true);
    expect(result.triggeredAt).toBe(120_000); expect(result.beforeEma).toBe(true);
  });
  it("sequences warning, exhaustion watch and local trigger without claiming trend confirmation", () => {
    const c = series(130, () => 100);
    const hours = [10, 11, 15, 11, 10, 11, 13, 11, 10, 14];
    const lower = hours.map((h, i) => ({ t: 115 * D + 4 * 3_600_000 + i * 300_000, o: 108, h: 100 + h, l: 99, c: i === 9 ? 114 : 109, v: 100 }));
    const x = buildCtx(c, [], D, 7 * D, undefined, lower, 300_000, "5m");
    x.piv = [{ i: 100, p: 95, hi: false }, { i: 104, p: 120, hi: true }, { i: 108, p: 115, hi: true }, { i: 110, p: 90, hi: false }];
    x.rsi.fill(30); x.rsi[100] = 20;
    x.ml.fill(-5); x.ml[100] = -10;
    x.mh.fill(-5); x.mh[100] = -10; x.mh[112] = -4; x.mh[113] = -3; x.mh[114] = -2;
    x.adx.fill(40); x.adx[114] = 30;
    x.pdi.fill(10); x.mdi.fill(30); x.e20.fill(90); x.e50.fill(100);
    const s = lifecycle(x, 114, "BULL", 115 * D + 10 * 3_600_000);
    expect(s.events.map(e => e.stage)).toEqual(["EARLY WARNING", "REVERSAL WATCH", "STRUCTURE TRIGGERED"]);
    expect(s.trigger).toBe(113); expect(s.triggerBeforeEma).toBe(true); expect(s.emaPending).toBe(true);
    expect(s.invalidation).toBe(evaluate(x, 113, "BULL").invalidation);
    const historical = lifecycle(x, 113, "BULL");
    expect(historical.triggerTime).toBeNull();
  });
});
