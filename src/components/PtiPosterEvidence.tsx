import type { PtiResult } from '@/lib/pti-scan';
import type { EvidenceLine, EvidencePoint, OscillatorBar } from '@/lib/pti-chart-evidence';
import type { Candle } from '@/lib/indicators';

const num = (v: number | null | undefined) => v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const time = (v: number) => new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
type Level = { label: string; price: number; tone: 'gold' | 'bull' | 'bear' };
function PriceChart({ candles, points = [], lines = [], levels, label }: { candles: Candle[]; points?: EvidencePoint[]; lines?: EvidenceLine[]; levels: Level[]; label: string }) {
  if (!candles.length) return null;
  const W = 820, H = 265, left = 18, right = 126, top = 18, bottom = 25;
  const vals = [...candles.flatMap(c => [c.h, c.l]), ...levels.map(l => l.price)];
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = Math.max((hi - lo) * .1, hi * .002);
  const y = (v: number) => top + (hi + pad - v) / (hi - lo + 2 * pad) * (H - top - bottom);
  const bw = (W - left - right) / candles.length, x = (i: number) => left + (i + .5) * bw;
  const ix = (t: number) => candles.findIndex(c => c.t === t);
  const rows = levels.map(l => ({ ...l, actualY: y(l.price), labelY: y(l.price) })).sort((a, b) => a.actualY - b.actualY);
  for (let i = 0; i < rows.length; i++) { const row = rows[i], prev = rows[i - 1]; if (row) row.labelY = Math.max(row.actualY, prev ? prev.labelY + 15 : 12); }
  const end = rows.at(-1); if (end && end.labelY > H - 12) rows.forEach(row => row.labelY -= end.labelY - (H - 12));
  return <>
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
      {candles.map((c, i) => <g key={c.t} stroke={`var(--${c.c >= c.o ? 'bull' : 'bear'})`} fill={`var(--${c.c >= c.o ? 'bull' : 'bear'})`}><line x1={x(i)} x2={x(i)} y1={y(c.h)} y2={y(c.l)} /><rect x={x(i) - bw * .3} y={y(Math.max(c.o, c.c))} width={Math.max(.8, bw * .6)} height={Math.max(.8, Math.abs(y(c.o) - y(c.c)))} /></g>)}
      {lines.map((l, i) => { const a = ix(l.from.time), b = ix(l.to.time); if (a < 0 || b < 0) return null; return <line key={i} x1={x(a)} x2={x(b)} y1={y(l.from.price)} y2={y(l.to.price)} stroke="var(--gold)" strokeWidth={2} />; })}
      {rows.map(l => <g key={l.label}><line x1={left} x2={W - right} y1={l.actualY} y2={l.actualY} stroke={`var(--${l.tone})`} strokeDasharray="4 4" opacity={.7} /><path d={`M${W-right},${l.actualY} L${W-right+8},${l.labelY} L${W-right+12},${l.labelY}`} fill="none" stroke={`var(--${l.tone})`} /><text x={W-right+16} y={l.labelY+3} fontSize={10} fill={`var(--${l.tone})`}>{l.label} ₹{num(l.price)}</text></g>)}
      {points.map((p, i) => { const index = ix(p.time); if (index < 0) return null; return <g key={`${p.time}-${i}`}><circle cx={x(index)} cy={y(p.price)} r={8} fill="var(--panel)" stroke="var(--gold)" strokeWidth={1.8} /><text x={x(index)} y={y(p.price)+3} textAnchor="middle" fill="var(--gold)" fontSize={9}>{i+1}</text></g>; })}
      {[0, Math.floor(candles.length / 2), candles.length - 1].map(i => { const c = candles[i]; return c ? <text key={i} x={x(i)} y={H-4} textAnchor={i === 0 ? 'start' : i === candles.length-1 ? 'end' : 'middle'} fontSize={9} fill="var(--muted-foreground)">{time(c.t)}</text> : null; })}
    </svg>
    {points.length > 0 && <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[10px] font-mono">{points.map((p, i) => <div key={`${p.time}-${i}`}><b className="text-gold">{i+1} · {p.label}</b> ₹{num(p.price)} · {time(p.time)} IST</div>)}</div>}
    {lines.length > 0 && <p className="mt-1 text-[10px] text-muted-foreground">Gold: {[...new Set(lines.map(l => l.label))].join(' · ')}. No projected price path.</p>}
  </>;
}
function OscillatorChart({ bars, keys, points = [], label, hist = false }: { bars: OscillatorBar[]; keys: ('rsi' | 'k' | 'd' | 'hist')[]; points?: EvidencePoint[]; label: string; hist?: boolean }) {
  const W = 820, H = 125, left = 18, right = 126;
  const vals = bars.flatMap(b => keys.map(k => b[k])).filter((v): v is number => v != null);
  if (!vals.length) return <p className="text-xs text-muted-foreground">{label}: insufficient indicator history.</p>;
  const max = hist ? Math.max(...vals.map(Math.abs), .001) : 100;
  const y = (v: number) => hist ? H/2 - v/max * (H/2 - 14) : 10 + (100-v)/100 * (H-24);
  const x = (i: number) => left + (i+.5) / bars.length * (W-left-right);
  const colors = { rsi: 'gold', k: 'bull', d: 'bear', hist: 'gold' };
  return <div className="mt-2 border-t border-border pt-2">
    <p className="text-[10px] font-semibold">{label} · {keys.map(k => `${k === 'k' ? '%K' : k === 'd' ? '%D' : k.toUpperCase()} ${num(bars.at(-1)?.[k])}`).join(' / ')}</p>
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
      {(hist ? [0] : keys.includes('rsi') ? [30,40,50,60,70] : [30,70]).map(v => <g key={v}><line x1={left} x2={W-right} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeDasharray="3 4" /><text x={W-right+8} y={y(v)+3} fontSize={9} fill="var(--muted-foreground)">{v}</text></g>)}
      {keys.map(k => { let fresh = true; const path = bars.map((b,i) => { const v = b[k]; if (v == null) { fresh = true; return ''; } const p = `${fresh ? 'M' : 'L'}${x(i)},${y(v)}`; fresh = false; return p; }).join(' '); return <path key={k} d={path} fill="none" stroke={`var(--${colors[k]})`} strokeWidth={1.6} />; })}
      {keys.filter(k => k !== 'd').map(k => { const matches = points.map(p => ({ p, i: bars.findIndex(b => b.time === p.time) })).filter(a => a.i >= 0 && bars[a.i]?.[k] != null); if (matches.length !== 2) return null;
        return <g key={k}><polyline points={matches.map(a => `${x(a.i)},${y(bars[a.i]?.[k] ?? 0)}`).join(' ')} fill="none" stroke={`var(--${colors[k]})`} strokeWidth={2.5} strokeDasharray="5 3" />{matches.map((a,j) => <g key={a.p.time}><circle cx={x(a.i)} cy={y(bars[a.i]?.[k] ?? 0)} r={4} fill="var(--panel)" stroke={`var(--${colors[k]})`} /><text x={x(a.i)} y={Math.min(H-4, Math.max(10,y(bars[a.i]?.[k] ?? 0) + (j ? 15 : -9)))} textAnchor="middle" fontSize={9} fill={`var(--${colors[k]})`}>P{j+1} {num(bars[a.i]?.[k])}</text></g>)}</g>;
      })}
    </svg>
  </div>;
}
export function PtiPosterEvidence({ result: r, entry, t1, t2 }: { result: PtiResult; entry: number; t1: number; t2: number }) {
  const e = r.chartEvidence;
  if (!e) return <section className="border-y border-border py-3 text-xs text-muted-foreground">This saved result predates chart evidence. Run a fresh Fyers scan to capture the actual pattern and oscillator candles; no chart confirmation has been invented.</section>;
  const p = e.pattern, dv = e.divergence;
  const matched = dv.points.map(point => ({ point, osc: e.h4Osc.find(b => b.time === point.time) }));
  const comparison = (key: 'rsi' | 'k' | 'hist') => { const a = matched[0]?.osc?.[key], b = matched[1]?.osc?.[key]; if (a == null || b == null) return 'Not available'; const agrees = r.divergence.type === 'Bullish' ? b > a : b < a; return `${num(a)} → ${num(b)} · ${agrees ? 'supports divergence' : 'does not support divergence'}`; };
  const plan: Level[] = [{ label: 'ENTRY', price: entry, tone: 'gold' }, { label: 'STOP', price: r.plan.invalidation, tone: 'bear' }, { label: 'T1', price: t1, tone: 'bull' }, { label: 'T2', price: t2, tone: 'bull' }];
  return <section aria-label="PTI graphical confirmation evidence" className="space-y-4 border-y border-border py-3">
    <div><h3 className="text-xs font-bold text-gold">DAILY · {p?.name ?? 'No qualifying chart pattern detected'}</h3><p className="mb-2 text-[10px] text-muted-foreground">{p?.status ?? 'Price context only — do not treat this chart as a detected pattern.'} · Candle timestamps in IST</p>
      <PriceChart candles={e.daily} points={p?.points} lines={p?.lines} levels={p?.trigger != null ? [{ label: 'PATTERN', price: p.trigger, tone: 'gold' }] : []} label="Daily detected pattern and exact price thresholds" />
    </div>
    <div><h3 className="text-xs font-bold text-gold">4H · PRICE / DIVERGENCE / TRADE LEVELS</h3><p className="mb-2 text-[10px] text-muted-foreground">{r.divergence.type === 'None' ? 'No qualifying price–RSI/MACD divergence detected.' : `${r.divergence.type} price–${dv.indicator} divergence · ${dv.status}`}. Entry setup: {r.entry.tf}{r.entry.tf === '1H' ? '; this is the 4H divergence chart, not the 1H entry chart' : '; trade levels are overlaid on completed 4H candles'}.</p>
      <PriceChart candles={e.h4} points={dv.points} lines={dv.points.length === 2 ? [{ label: 'Matched divergence price pivots', from: dv.points[0], to: dv.points[1] }].filter((l): l is EvidenceLine => !!l.from && !!l.to) : []} levels={[...plan, ...(dv.trigger != null ? [{ label: 'DIV CONFIRM', price: dv.trigger, tone: 'gold' as const }] : [])]} label="4H completed price candles with matched divergence pivots and trade levels" />
      <OscillatorChart bars={e.h4Osc} keys={['rsi']} points={dv.points} label="4H RSI 14 · gold" />
      <OscillatorChart bars={e.h4Osc} keys={['k','d']} points={dv.points} label="4H Stochastic 14,3,3 · green %K / red %D" />
      {dv.indicator === 'MACD' && <OscillatorChart bars={e.h4Osc} keys={['hist']} points={dv.points} hist label="4H MACD histogram · detected divergence indicator" />}
      {matched.length === 2 && <div className="mt-2 grid grid-cols-1 gap-1 text-[10px] sm:grid-cols-3"><p>RSI: {comparison('rsi')}</p><p>Stoch %K: {comparison('k')}</p><p>MACD histogram: {comparison('hist')}</p></div>}
      <p className="mt-2 text-[10px] text-muted-foreground">Dashed oscillator lines compare the exact same completed 4H price-pivot timestamps P1/P2. Stochastic is corroboration only, not an added scan rule. A divergence is not an entry by itself.</p>
    </div>
    <div><h3 className="text-xs font-bold text-gold">DAILY · WAVE CONFIRMATION</h3><OscillatorChart bars={e.dailyOsc} keys={['rsi']} label="Daily RSI 14 · gold" /><OscillatorChart bars={e.dailyOsc} keys={['k','d']} label="Daily Stochastic 14,3,3 · green %K / red %D" /><p className="text-[10px] text-muted-foreground">Daily RSI and Stochastic share the same daily candles; they are separate from the 4H divergence above.</p></div>
    <p className="text-[10px] text-muted-foreground">Daily through {e.daily.at(-1) ? time(e.daily.at(-1)?.t ?? 0) : '—'} IST · 4H through {e.h4.at(-1) ? time(e.h4.at(-1)?.t ?? 0) : '—'} IST. Levels are a saved planning snapshot, not live chart quotes. Pattern ratings and setup scores are heuristic, not verified accuracy percentages or guarantees.</p>
  </section>;
}
