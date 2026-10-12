import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Download, FileText, Moon, Printer, Sun } from "lucide-react";
import { toast } from "sonner";
import { downloadJpeg, downloadPdf, stamp } from "@/lib/exporters";
import type { Candle } from "@/lib/indicators";
import { SaveToSticky } from "@/components/SaveToSticky";

const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));

export type PosterData = {
  module: string;
  symbol: string;
  subtitle: string;
  direction: "bull" | "bear";
  badge: string;
  score: number;
  grade: string;
  entry: number | null;
  entryType: string;
  entryNote: string;
  stop: number;
  t1: number;
  t2?: number | null;
  t3?: number | null;
  risk: number | null;
  rr1: number | null;
  rr2?: number | null;
  current: number;
  trigger?: number | null;
  stats: [string, string][];
  invalidates: string;
  candleAt: number;
  filename: string;
  chart?: {
    candles: Candle[];
    timeframe: string;
    points: { label: string; price: number; time: number }[];
    nextWave: string;
    confidence: number;
  };
  elliottDetails?: {
    points: { label: string; price: number; time: number }[];
    fibonacci: string;
    rules: { rule: string; pass: boolean }[];
    timeline: {
      wave: string;
      price: number;
      earliest: number;
      likely: number;
      latest: number;
      prob: number;
      basis: string;
    }[];
    guide: string;
    reasons: string[];
    hold: string;
  };
  confirmationCharts?: ReactNode;
  analysisDetails?: {
    summary: string;
    snapshots?: { label: string; lines: string[] }[];
    metrics?: [string, string][];
    spark?: { values: number[]; label: string; level?: number; levelLabel?: string };
    sections?: { title: string; items: string[]; tone?: "default" | "bull" | "bear" | "warn" }[];
    breakdown?: { label: string; points: string; note: string }[];
    note?: string;
  };
};

const posterDay = (time: number) => new Date(time).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" });

function PosterWaveChart({ d }: { d: PosterData }) {
  const chart = d.chart;
  if (!chart || chart.candles.length === 0) return null;
  const W = 820, H = 310, left = 8, right = 92, top = 26, bottom = 22;
  const projected = [d.stop, d.trigger, d.t1, d.t2, d.t3].filter((value): value is number => value != null);
  const prices = [...chart.candles.flatMap(candle => [candle.h, candle.l]), ...chart.points.map(point => point.price), ...projected];
  const rawHigh = Math.max(...prices), rawLow = Math.min(...prices), pad = Math.max((rawHigh - rawLow) * 0.08, rawHigh * 0.002);
  const high = rawHigh + pad, low = rawLow - pad;
  const plotW = W - left - right, plotH = H - top - bottom;
  const candleW = plotW / Math.max(chart.candles.length + 7, 1);
  const x = (index: number) => left + candleW * (index + 0.5);
  const y = (price: number) => top + ((high - price) / Math.max(high - low, 1e-9)) * plotH;
  const indexForTime = (time: number) => chart.candles.findIndex(candle => candle.t === time);
  const bull = d.direction === "bull";
  const futureX = [chart.candles.length + 1, chart.candles.length + 3, chart.candles.length + 5].map(x);
  const futurePrices = [d.trigger ?? d.entry ?? d.current, d.t1, d.t2 ?? d.t1];
  const historicalPath = chart.points.map(point => {
    const index = indexForTime(point.time);
    return index < 0 ? null : `${x(index)},${y(point.price)}`;
  }).filter((point): point is string => point != null).join(" ");
  const levels = [
    { label: "STOP", price: d.stop, color: "var(--bear)" },
    { label: "TRIGGER", price: d.trigger, color: "var(--gold)" },
    { label: "T1", price: d.t1, color: "var(--bull)" },
    { label: "T2", price: d.t2, color: "var(--bull)" },
    { label: "T3", price: d.t3, color: "var(--bull)" },
  ].filter((level): level is { label: string; price: number; color: string } => level.price != null);
  return (
    <div className="rounded-md border border-border bg-background/50 p-2">
      <div className="mb-1 flex items-center justify-between gap-2 text-[9px] uppercase text-muted-foreground">
        <span>{chart.timeframe} candles · confirmed pivots</span>
        <span>Projected {chart.nextWave} scenario · confidence {chart.confidence}/100</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" aria-label="Elliott Wave candle chart and projected price path">
        <rect x={x(chart.candles.length)} y={top} width={W - right - x(chart.candles.length)} height={plotH} fill="var(--muted)" opacity="0.22" />
        <text x={x(chart.candles.length) + 5} y={top + 12} fontSize={9} fill="var(--muted-foreground)">PLANNING ZONE</text>
        {chart.candles.map((candle, index) => {
          const up = candle.c >= candle.o, color = up ? "var(--bull)" : "var(--bear)";
          return <g key={candle.t} stroke={color} fill={color}>
            <line x1={x(index)} x2={x(index)} y1={y(candle.h)} y2={y(candle.l)} />
            <rect x={x(index) - candleW * 0.3} width={Math.max(1, candleW * 0.6)} y={y(Math.max(candle.o, candle.c))} height={Math.max(1, Math.abs(y(candle.o) - y(candle.c)))} />
          </g>;
        })}
        {levels.map(level => <g key={level.label}>
          <line x1={left} x2={W - right + 4} y1={y(level.price)} y2={y(level.price)} stroke={level.color} strokeWidth={1} strokeDasharray="4 4" opacity="0.75" />
          <text x={W - right + 8} y={y(level.price) + 3} fontSize={9} fill={level.color}>{level.label} ₹{fmt(level.price)}</text>
        </g>)}
        {historicalPath && <polyline points={historicalPath} fill="none" stroke="var(--gold)" strokeWidth={2.4} />}
        {chart.points.map(point => {
          const index = indexForTime(point.time); if (index < 0) return null;
          return <g key={`${point.label}-${point.time}`}>
            <circle cx={x(index)} cy={y(point.price)} r={9} fill="var(--background)" stroke="var(--gold)" strokeWidth={2} />
            <text x={x(index)} y={y(point.price) + 3} textAnchor="middle" fontSize={9} fontWeight={700} fill="var(--gold)">{point.label}</text>
          </g>;
        })}
        <polyline points={`${x(chart.candles.length - 1)},${y(d.current)} ${futureX[0]},${y(futurePrices[0])} ${futureX[1]},${y(futurePrices[1])} ${futureX[2]},${y(futurePrices[2])}`} fill="none" stroke={bull ? "var(--bull)" : "var(--bear)"} strokeWidth={2.5} strokeDasharray="7 5" />
        <line x1={x(chart.candles.length - 1)} y1={y(d.current)} x2={futureX[1]} y2={y(d.stop)} stroke="var(--bear)" strokeWidth={1.5} strokeDasharray="3 5" opacity="0.8" />
        <text x={futureX[0]} y={y(futurePrices[0]) - 7} textAnchor="middle" fontSize={9} fill="var(--gold)">CONFIRM</text>
        <text x={futureX[1]} y={y(d.stop) + 13} textAnchor="middle" fontSize={9} fill="var(--bear)">COUNT FAILS</text>
      </svg>
      <div className="flex justify-between gap-3 text-[9px] text-muted-foreground">
        <span>Solid gold = detected pivots</span><span>Dashed = possible path after confirmation, not a forecast guarantee</span>
      </div>
    </div>
  );
}

function PosterSpark({ spark }: { spark: NonNullable<NonNullable<PosterData["analysisDetails"]>["spark"]> }) {
  const W = 820, H = 115;
  if (spark.values.length < 2) return null;
  const prices = spark.level == null ? spark.values : [...spark.values, spark.level];
  const high = Math.max(...prices), low = Math.min(...prices);
  const x = (index: number) => (index / Math.max(spark.values.length - 1, 1)) * W;
  const y = (value: number) => H - 7 - ((value - low) / Math.max(high - low, 1e-9)) * (H - 20);
  return (
    <div className="rounded-md border border-border bg-background/40 p-2">
      <div className="mb-1 text-[9px] uppercase text-muted-foreground">{spark.label}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" aria-label={spark.label}>
        {spark.level != null && <>
          <line x1={0} x2={W} y1={y(spark.level)} y2={y(spark.level)} stroke="var(--bear)" strokeDasharray="5 4" />
          <text x={4} y={Math.max(10, y(spark.level) - 4)} fontSize={9} fill="var(--bear)">{spark.levelLabel ?? "LEVEL"} ₹{fmt(spark.level)}</text>
        </>}
        <polyline fill="none" stroke="var(--gold)" strokeWidth={2} points={spark.values.map((value, index) => `${x(index)},${y(value)}`).join(" ")} />
      </svg>
    </div>
  );
}

const analysisTone = {
  default: "",
  bull: "text-bull",
  bear: "text-bear",
  warn: "text-warn",
} as const;

function PosterAnalysis({ details }: { details: NonNullable<PosterData["analysisDetails"]> }) {
  return (
    <div className="space-y-3">
      <div className="rounded-md border border-border bg-background/40 p-3 text-xs">
        <div className="mb-1 text-[10px] uppercase text-gold">Analysis summary</div>
        <p className="font-semibold">{details.summary}</p>
      </div>
      {details.snapshots && details.snapshots.length > 0 && (
        <div className={`grid gap-2 ${details.snapshots.length >= 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {details.snapshots.map(snapshot => <div key={snapshot.label} className="rounded-md border border-border bg-background/40 p-2 text-[10px]">
            <div className="mb-1 uppercase text-gold">{snapshot.label}</div>
            {snapshot.lines.map(line => <div key={line} className="font-mono">{line}</div>)}
          </div>)}
        </div>
      )}
      {details.metrics && details.metrics.length > 0 && (
        <div className="grid grid-cols-4 gap-2">
          {details.metrics.map(([label, value]) => <div key={label} className="rounded-md border border-border bg-background/40 p-2">
            <div className="text-[9px] uppercase text-muted-foreground">{label}</div><div className="font-mono text-xs font-semibold">{value}</div>
          </div>)}
        </div>
      )}
      {details.spark && <PosterSpark spark={details.spark} />}
      {details.sections && details.sections.length > 0 && (
        <div className={`grid gap-2 ${details.sections.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
          {details.sections.map(section => <div key={section.title} className="rounded-md border border-border bg-background/40 p-3 text-xs">
            <div className="mb-1 text-[10px] uppercase text-gold">{section.title}</div>
            <ul className={`space-y-0.5 ${analysisTone[section.tone ?? "default"]}`}>{section.items.map((item, index) => <li key={`${item}-${index}`}>• {item}</li>)}</ul>
          </div>)}
        </div>
      )}
      {details.breakdown && details.breakdown.length > 0 && (
        <div className="rounded-md border border-border bg-background/40 p-3 text-xs">
          <div className="mb-1 text-[10px] uppercase text-gold">Score breakdown</div>
          <table className="w-full table-fixed"><tbody>{details.breakdown.map(row => <tr key={row.label} className="border-t border-border/50 align-top">
            <td className="w-[28%] py-1 font-semibold">{row.label}</td><td className="w-[12%] py-1 font-mono font-bold">{row.points}</td><td className="py-1 text-muted-foreground">{row.note}</td>
          </tr>)}</tbody></table>
        </div>
      )}
      {details.note && <p className="text-[9px] text-muted-foreground">{details.note}</p>}
    </div>
  );
}

export function TradePoster({ d }: { d: PosterData }) {
  const ref = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const bull = d.direction === "bull";
  const cell = (l: string, v: string, c = "") => (
    <div className="rounded-md border border-border bg-background/40 p-2">
      <div className="text-[9px] uppercase tracking-wide text-muted-foreground">{l}</div>
      <div className={`font-mono text-sm font-bold ${c}`}>{v}</div>
    </div>
  );
  const targets = [d.t1, d.t2, d.t3].filter((t): t is number => t != null);
  const printPoster = () => {
    const poster = ref.current;
    if (!poster) return;
    const printableWidth = 1070;
    const printableHeight = 740;
    const scale = Math.min(1, printableWidth / poster.scrollWidth, printableHeight / poster.scrollHeight);
    poster.style.setProperty("--poster-print-scale", String(scale));
    poster.style.setProperty("--poster-print-width", `${100 / scale}%`);
    window.print();
  };
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="text-[11px] uppercase text-gold">Trade plan poster</div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="flex rounded-md border border-border bg-background p-0.5" aria-label="Poster theme">
            <Button size="sm" variant={theme === "light" ? "secondary" : "ghost"} className="h-7 px-2" onClick={() => setTheme("light")} aria-pressed={theme === "light"}>
              <Sun className="h-3.5 w-3.5" />White
            </Button>
            <Button size="sm" variant={theme === "dark" ? "secondary" : "ghost"} className="h-7 px-2" onClick={() => setTheme("dark")} aria-pressed={theme === "dark"}>
              <Moon className="h-3.5 w-3.5" />Dark
            </Button>
          </div>
          <Button size="sm" variant="outline" onClick={printPoster}>
            <Printer className="mr-1.5 h-4 w-4" />Print
          </Button>
          <Button size="sm" variant="outline" onClick={() => downloadJpeg(ref.current, `${d.filename}-${theme}-${stamp()}`).then(() => toast.success(`${theme === "light" ? "White" : "Dark"} poster downloaded`)).catch(e => toast.error(String(e)))}>
            <Download className="mr-1.5 h-4 w-4" />Download poster
          </Button>
          <Button size="sm" variant="outline" onClick={() => downloadPdf(ref.current, `${d.filename}-${theme}-${stamp()}`).then(() => toast.success("A4 PDF ready")).catch(e => toast.error(String(e)))}>
            <FileText className="mr-1.5 h-4 w-4" />A4 PDF
          </Button>
          <SaveToSticky snapshot={() => ({ module: d.module, symbol: d.symbol, subtitle: d.subtitle, direction: d.direction, badge: d.badge, score: d.score, grade: d.grade, current: d.current, entry: d.entry, stop: d.stop, targets, rr1: d.rr1, invalidates: d.invalidates, stats: d.stats })} />
        </div>
      </div>
      <div ref={ref} data-poster-theme={theme} className={`trade-poster-print poster-theme-${theme} space-y-3 rounded-xl border-2 border-gold bg-panel p-5`}>
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-gold">TradeStrike AI · {d.module}</div>
            <div className="text-3xl font-black">{d.symbol}</div>
            <div className="text-xs text-muted-foreground">{d.subtitle}</div>
          </div>
          <div className="text-right">
            <div className={`text-lg font-black ${bull ? "text-bull" : "text-bear"}`}>{bull ? "BULLISH" : "BEARISH"}</div>
            <div className="text-xs">{d.badge} · {d.score}/100 · {d.grade}</div>
          </div>
        </div>
        {d.entry != null ? (
          <div className={`rounded-lg border p-3 ${bull ? "border-bull" : "border-bear"}`}>
            <div className="text-[10px] uppercase text-muted-foreground">Suggested next entry — {d.entryType}</div>
            <div className={`font-mono text-3xl font-black ${bull ? "text-bull" : "text-bear"}`}>₹{fmt(d.entry)}</div>
            <div className="text-xs text-muted-foreground">{d.entryNote}</div>
          </div>
        ) : <div className="rounded-lg border border-bear p-3 text-sm text-bear">Setup invalidated — no entry.</div>}
        <div className="grid grid-cols-3 gap-2">
          {cell("Current", fmt(d.current))}
          {d.trigger != null && cell("Trigger", fmt(d.trigger))}
          {cell("Stop loss", fmt(d.stop), "text-bear")}
          {targets.map((t, i) => cell(`Target ${i + 1}`, fmt(t), "text-bull"))}
          {cell("Risk / unit", fmt(d.risk))}
          {cell("R:R to T1", d.rr1 != null ? `1:${d.rr1}` : "—")}
          {d.rr2 != null && cell("R:R to T2", `1:${d.rr2}`)}
        </div>
        <div className="grid grid-cols-4 gap-2 text-center text-[10px]">
          {d.stats.map(([l, v]) => <div key={l}>{l} <b className="font-mono">{v}</b></div>)}
        </div>
        <PosterWaveChart d={d} />
        {d.elliottDetails && (
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-md border border-border bg-background/40 p-3 text-xs">
                <div className="mb-2 text-[10px] uppercase text-gold">Wave points (completed daily candles)</div>
                <table className="w-full font-mono">
                  <tbody>{d.elliottDetails.points.map(point => (
                    <tr key={`${point.label}-${point.time}`}>
                      <td className="pr-2 font-bold text-gold">{point.label}</td>
                      <td>₹{fmt(point.price)}</td>
                      <td className="text-right text-muted-foreground">{posterDay(point.time)}</td>
                    </tr>
                  ))}</tbody>
                </table>
                <div className="mt-2 text-muted-foreground">{d.elliottDetails.fibonacci}</div>
              </div>
              <div className="rounded-md border border-border bg-background/40 p-3 text-xs">
                <div className="mb-2 text-[10px] uppercase text-gold">Elliott rule check</div>
                <ul className="space-y-1">{d.elliottDetails.rules.map(rule => (
                  <li key={rule.rule} className="flex gap-1.5">
                    <span className={rule.pass ? "text-bull" : "text-bear"}>{rule.pass ? "✓" : "✕"}</span>
                    <span>{rule.rule}</span>
                  </li>
                ))}</ul>
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/40 p-3 text-xs">
              <div className="mb-2 text-[10px] uppercase text-gold">Wave time &amp; price projections (Fibonacci time cycles)</div>
              <div className="overflow-hidden">
                <table className="w-full table-fixed">
                  <thead className="text-[9px] text-muted-foreground"><tr><th className="w-[31%] text-left">Next wave</th><th className="text-left">Price</th><th className="text-left">Earliest</th><th className="text-left">Most likely</th><th className="text-left">Latest</th><th className="text-right">Chance</th></tr></thead>
                  <tbody className="font-mono">{d.elliottDetails.timeline.map(item => (
                    <tr key={item.wave} className="border-t border-border/50 align-top">
                      <td className="py-1.5 pr-2 font-sans font-semibold">{item.wave}<div className="text-[9px] font-normal text-muted-foreground">{item.basis}</div></td>
                      <td className="py-1.5">₹{fmt(item.price)}</td>
                      <td className="py-1.5">{posterDay(item.earliest)}</td>
                      <td className="py-1.5 font-bold text-gold">{posterDay(item.likely)}</td>
                      <td className="py-1.5">{posterDay(item.latest)}</td>
                      <td className={`py-1.5 text-right font-bold ${item.prob >= 65 ? "text-bull" : item.prob >= 50 ? "text-gold" : "text-bear"}`}>{item.prob}%</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <p className="mt-2 text-[9px] text-muted-foreground">Chance estimates whether price reaches the projected zone. Dates are planning windows based on trading sessions; use confirmation, price levels, and the stop for decisions.</p>
            </div>
            <div className="rounded-md border border-border bg-background/40 p-3 text-xs">
              <div className="mb-1 text-[10px] uppercase text-gold">Analyst view</div>
              <p className="mb-2 font-semibold">{d.elliottDetails.guide}</p>
              <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">{d.elliottDetails.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
              <p className="mt-2"><span className="text-bear">Count is wrong if: </span>{d.invalidates}. Suggested holding: {d.elliottDetails.hold}.</p>
            </div>
          </div>
        )}
        {d.confirmationCharts}
        {d.analysisDetails && <PosterAnalysis details={d.analysisDetails} />}
        <div className="text-[11px]"><span className="text-bear">Invalidates: </span>{d.invalidates}</div>
        <div className="flex justify-between border-t border-border pt-2 text-[9px] text-muted-foreground">
          <span>Candle {new Date(d.candleAt).toLocaleString("en-IN")}</span><span>Research only — not investment advice</span>
        </div>
      </div>
    </div>
  );
}
