import type { DivFinding, DivComponent } from "@/lib/divergence-scan";
import type { DivEvidence } from "@/lib/divergence.functions";

const format = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 3 });
export function DivergenceEvidence({ finding: f, evidence: e }: { finding: DivFinding; evidence: DivEvidence }) {
  const c = e.candles, W = 900, left = 20, right = 785, step = (right - left) / Math.max(1, c.length);
  const x = (i: number) => left + (i + 0.5) * step, idx = (t: number) => c.findIndex(z => z.t === t);
  const a = f.anchors[0], b = f.anchors[1], ia = idx(a.t), ib = idx(b.t);
  if (!c.length || ia < 0 || ib < 0) return <p className="text-bear">Matched chart evidence is unavailable.</p>;
  const date = (t: number) => new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "2-digit" });
  const anchors = (y: (v: number) => number, va: number, vb: number) => <g><line x1={x(ia)} y1={y(va)} x2={x(ib)} y2={y(vb)} stroke="var(--gold)" strokeWidth={2.5} /><circle cx={x(ia)} cy={y(va)} r={4} fill="var(--gold)" /><circle cx={x(ib)} cy={y(vb)} r={4} fill="var(--gold)" /><text x={x(ia)} y={y(va) - 9} textAnchor="middle" fill="var(--foreground)" fontSize={11}>{format(va)}</text><text x={x(ib)} y={y(vb) + 18} textAnchor="middle" fill="var(--foreground)" fontSize={11}>{format(vb)}</text></g>;
  const hi = Math.max(...c.map(z => z.h)), lo = Math.min(...c.map(z => z.l)), py = (v: number) => 28 + (hi - v) / (hi - lo || 1) * 190;
  function oscillator(component: DivComponent, first: boolean) {
    if (component === "Price") return null;
    const key = component.startsWith("RSI") ? "rsi" : component.startsWith("Stochastic %K") ? "k" : component.startsWith("Stochastic %D") ? "d" : component.startsWith("MACD line") ? "line" : "hist";
    const values = e.indicators[key], finite = values.filter((z): z is number => z !== null && Number.isFinite(z));
    const bounded = key === "rsi" || key === "k" || key === "d", min = bounded ? 0 : Math.min(0, ...finite), max = bounded ? 100 : Math.max(0, ...finite), y = (v: number) => 25 + (max - v) / (max - min || 1) * 95;
    return <section key={component}><h4 className="mb-1 text-xs font-medium">{component} · {f.tf}</h4><svg role="img" aria-label={`${component} divergence evidence`} viewBox={`0 0 ${W} 160`} className="w-full rounded border border-border bg-panel">
      {[min, (min + max) / 2, max].map((v, i) => <g key={i}><line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke="var(--border)" /><text x={800} y={y(v) + 4} fill="var(--muted-foreground)" fontSize={11}>{format(v)}</text></g>)}
      <path d={values.map((v, i) => v === null ? "" : `${i === 0 || values[i - 1] === null ? "M" : "L"}${x(i)} ${y(v)}`).join(" ")} fill="none" stroke={first ? "var(--primary)" : "var(--bull)"} strokeWidth={1.6} />
      {anchors(y, first ? a.first : a.second, first ? b.first : b.second)}<text x={x(ia)} y={151} textAnchor="middle" fill="var(--muted-foreground)" fontSize={10}>{date(a.t)}</text><text x={x(ib)} y={151} textAnchor="middle" fill="var(--muted-foreground)" fontSize={10}>{date(b.t)}</text>
    </svg></section>;
  }
  return <div className="space-y-3"><section><h4 className="mb-1 text-xs font-medium">Price candles · {f.tf} · matched swing {f.direction === "bull" ? "lows" : "highs"}</h4><svg role="img" aria-label={`${f.tf} candlestick divergence evidence`} viewBox={`0 0 ${W} 260`} className="w-full rounded border border-border bg-panel">
    {[lo, (hi + lo) / 2, hi].map(v => <g key={v}><line x1={left} x2={right} y1={py(v)} y2={py(v)} stroke="var(--border)" /><text x={800} y={py(v) + 4} fontSize={11} fill="var(--muted-foreground)">{format(v)}</text></g>)}
    {c.map((z, i) => <g key={z.t}><line x1={x(i)} x2={x(i)} y1={py(z.h)} y2={py(z.l)} stroke={z.c >= z.o ? "var(--bull)" : "var(--bear)"} /><rect x={x(i) - step * 0.3} width={Math.max(0.7, step * 0.6)} y={py(Math.max(z.o, z.c))} height={Math.max(1, Math.abs(py(z.o) - py(z.c)))} fill={z.c >= z.o ? "var(--bull)" : "var(--bear)"} /></g>)}
    {anchors(py, a.price, b.price)}<text x={x(ia)} y={250} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">{date(a.t)}</text><text x={x(ib)} y={250} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">{date(b.t)}</text>
  </svg></section>{oscillator(f.firstComponent, true)}{oscillator(f.secondComponent, false)}</div>;
}