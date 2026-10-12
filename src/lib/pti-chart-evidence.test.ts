import { describe, expect, it } from 'vitest';
import { buildPtiChartEvidence, oscillatorEvidence } from './pti-chart-evidence';
import { analyzePti } from './pti-scan';
import type { Candle } from './indicators';
const bars = (n: number, step = 86400_000): Candle[] => Array.from({ length: n }, (_, i) => ({ t: Date.UTC(2026, 3, 1) + i * step, o: 100 + i*.15, c: 101 + i*.15, h: 102 + i*.15, l: 99 + i*.15, v: 1000 + i*10 }));
const none = { type: 'None' as const, indicator: '—', points: '—', status: '—' };
describe('PTI poster evidence (presentation only)', () => {
  it('does not force a pattern or divergence when the engine detected none', () => {
    const e = buildPtiChartEvidence(bars(160), bars(90), null, none);
    expect(e.pattern).toBeNull(); expect(e.divergence.points).toEqual([]); expect(e.divergence.trigger).toBeNull();
    expect(e.daily).toHaveLength(125); expect(e.h4).toHaveLength(65);
  });
  it('preserves exact Daily rectangle thresholds and no oscillator fabrication', () => {
    const daily = bars(160), box = daily.slice(-30,-1);
    const e = buildPtiChartEvidence(daily, bars(90), { name:'Rectangle breakout', confidence:65 }, none);
    expect(e.pattern?.trigger).toBe(Math.max(...box.map(c=>c.h)));
    expect(e.pattern?.lines.map(l=>l.from.price)).toEqual([Math.max(...box.map(c=>c.h)), Math.min(...box.map(c=>c.l))]);
    expect(e.pattern?.lines.every(l=>daily.some(c=>c.t===l.from.time)&&daily.some(c=>c.t===l.to.time))).toBe(true);
  });
  it('marks two same-timeframe confirmed price pivots; ignores unconfirmed last bars', () => {
    const h4 = bars(90, 4*3600_000);
    const a = h4[55], b = h4[73], forming = h4[89];
    if (!a || !b || !forming) throw Error('fixture missing');
    a.l = 75; b.l = 72; forming.l = 65;
    const e = buildPtiChartEvidence(bars(160), h4, null, { type:'Bullish', indicator:'RSI', points:'fixture', status:'Unconfirmed' });
    expect(e.divergence.points.map(p=>p.time)).toEqual([a.t,b.t]);
    expect(e.divergence.points.map(p=>p.price)).toEqual([75,72]);
    expect(e.divergence.trigger).toBe(b.h);
    for (const p of e.divergence.points) expect(e.h4Osc.find(x=>x.time===p.time)?.rsi).not.toBeNull();
  });
  it('uses actual bearish high pivots and low confirmation threshold', () => {
    const h4 = bars(90); const a = h4[55], b = h4[73]; if (!a||!b) throw Error('fixture'); a.h=160; b.h=165;
    const e = buildPtiChartEvidence(bars(160), h4, null, {type:'Bearish',indicator:'MACD',points:'fixture',status:'Unconfirmed'});
    expect(e.divergence.points.map(p=>p.price)).toEqual([160,165]); expect(e.divergence.trigger).toBe(b.l);
  });
  it('never connects indicators across invalid warm-up values', () => {
    const e = oscillatorEvidence(bars(40), 40);
    expect(e[0]?.rsi).toBeNull(); expect(e[16]?.k).toBeNull(); expect(e[18]?.d).toBeNull(); expect(e[30]?.hist).toBeNull();
    expect(e[20]?.rsi).not.toBeNull(); expect(e[20]?.k).not.toBeNull(); expect(e[39]?.hist).not.toBeNull();
  });
  it('attaches auditable evidence to the same scan result and leaves levels finite', () => {
    const r = analyzePti('TEST', false, bars(180), bars(80, 7*86400_000), bars(160, 4*3600_000), bars(100,3600_000));
    expect(r).not.toBeNull(); expect(r?.chartEvidence?.h4.at(-1)?.t).toBe(r?.asOf);
    expect(r?.chartEvidence?.pattern?.name ?? null).toBe(r?.pattern?.name ?? null);
    expect(Number.isFinite(r?.plan.t2)).toBe(true);
  });
});
