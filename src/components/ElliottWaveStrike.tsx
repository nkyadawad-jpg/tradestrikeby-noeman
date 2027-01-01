import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Plug, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { scanEws, type EwsResult } from "@/lib/ews.functions";
import type { TfWave } from "@/lib/ews-scan";
import { fyersStatus } from "@/lib/obo.functions";
import { FNO_STOCKS } from "@/lib/fno-universe";
import { PA_UNIVERSE_500 } from "@/lib/pa-universe";
import { NSE_ALL } from "@/lib/nse-all";
import { ExportButtons } from "@/components/ExportButtons";
import { TradePoster } from "@/components/TradePoster";
const pc = (w: { progress: number | null }) => (w.progress != null ? ` (${w.progress}%)` : "");
import { downloadXlsx, stamp } from "@/lib/exporters";

const BATCH = 10;
const FNO_SET = new Set<string>(FNO_STOCKS);
const IDX = (s: string) => s.startsWith("NIFTY") || ["SENSEX", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY"].includes(s);
const ALL = Array.from(new Set([...FNO_STOCKS, ...PA_UNIVERSE_500, ...NSE_ALL])).filter(s => !IDX(s));
const UNI: Record<string, string[]> = { "250": Array.from(new Set(FNO_STOCKS)).filter(s => !IDX(s)).slice(0, 250), "500": ALL.slice(0, 500), "1000": ALL.slice(0, 1000) };
const fmt = (x: number | null | undefined) => (x == null ? "—" : x.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const MEM_KEY = "ews-memory", RES_KEY = "ews-results";

type MemStatus = "WAITING" | "ACTIVE" | "T1 HIT" | "T2 HIT" | "T3 HIT" | "INVALIDATED" | "RECLASSIFIED";
type Journey = { at: number; label: string; maturity: string; price: number };
type MemRec = { id: string; detectedAt: number; original: EwsResult; current: EwsResult; status: MemStatus; journey: Journey[] };

const dirCls = (d: string | null) => (d === "BULL" ? "text-bull" : d === "BEAR" ? "text-bear" : "text-muted-foreground");
const matCls = (m: string) => m === "EARLY" || m === "CONFIRMED" ? "border-bull/30 bg-bull/15 text-bull" : m === "DEVELOPING" ? "border-gold/30 bg-gold/15 text-gold" : "border-bear/30 bg-bear/15 text-bear";
const actCls = (a: string) => a === "ENTRY ACTIVE" ? "text-bull" : a.startsWith("WAIT FOR") ? "text-gold" : "text-bear";

function statusOf(m: MemRec, now: EwsResult | null, price: number): MemStatus {
  const o = m.original, s = o.direction === "BULL" ? 1 : -1;
  if ((price - o.invalidation) * s <= 0 || (price - o.stop) * s <= 0) return "INVALIDATED";
  if ((price - o.t3) * s >= 0) return "T3 HIT";
  if ((price - o.t2) * s >= 0) return "T2 HIT";
  if ((price - o.t1) * s >= 0) return "T1 HIT";
  if (now && (now.direction !== o.direction || now.wave !== o.wave)) return "RECLASSIFIED";
  return (price - o.h4.trigger) * s > 0 ? "ACTIVE" : "WAITING";
}

const rowOf = (r: EwsResult) => ({
  Symbol: r.symbol, Segment: r.fno ? "F&O" : "Non-F&O", Direction: r.direction, Wave: `Wave ${r.wave}`, Category: r.category, Maturity: r.maturity,
  "Wave confidence": r.confidence, "Rank score": r.rank, Action: r.action, Alignment: r.alignment.label, Conflict: r.conflict ?? "",
  "Live price": r.ltp ?? "", "4H close": r.price,
  "Weekly wave": r.weekly.label, "Weekly done %": r.weekly.progress ?? "", "4H done %": r.h4.progress ?? "", "1H done %": r.h1.progress ?? "", "Weekly conf": r.weekly.conf, "4H wave": r.h4.label, "4H conf": r.h4.conf, "1H wave": r.h1.label, "1H conf": r.h1.conf,
  "Entry zone": `${fmt(r.entry[0])} – ${fmt(r.entry[1])}`, Trigger: r.h4.trigger, Stop: r.stop, "Wave invalidation": r.invalidation, T1: r.t1, T2: r.t2, T3: r.t3, "Higher-TF target": r.htfTarget ?? "", "R:R (T2)": r.rr,
  "Wave points (4H)": r.h4.points.map(p => `${p.label}: ${p.price}`).join(" | "), Fibonacci: r.h4.fib,
  "Alternate count": r.h4.alt ? `${r.h4.alt.label} (${r.h4.alt.conf}) beyond ${r.h4.alt.trigger}` : "",
  "Confidence breakdown": r.h4.parts.map(p => `${p.label} ${p.pts}/${p.max}`).join("; ") + `; Multi-timeframe ${r.alignment.score}/15`,
  "Final context": r.context, "Candle time": new Date(r.asOf).toLocaleString("en-IN"),
});

function TfCard({ w }: { w: TfWave }) {
  return (
    <div className="rounded-md border border-border bg-background/40 p-2 text-xs">
      <div className="text-[10px] uppercase text-gold">{w.tf}</div>
      <div className={`font-semibold ${dirCls(w.dir)}`}>{w.label}</div>
      <div className="text-muted-foreground">{w.dir ? `Confidence ${w.conf}/85${w.maturity ? ` · ${w.maturity}` : ""}${w.ambiguous ? " · ambiguous" : ""}` : "No count forced"}</div>
    </div>
  );
}

function posterOf(r: EwsResult) {
  const bull = r.direction === "BULL", ref = bull ? r.entry[1] : r.entry[0], risk = Math.abs(ref - r.stop);
  const tfLines = (w: TfWave) => [w.label, w.dir ? `Conf ${w.conf}/85 · ${w.maturity ?? "—"}` : "No count forced", w.dir ? `Trigger ₹${fmt(w.trigger)} · Stop ₹${fmt(w.stop)}` : ""].filter(Boolean);
  return {
    module: "Elliott Wave Strike", symbol: r.symbol, subtitle: `${r.category} · ${r.fno ? "F&O" : "Non-F&O"} · ${r.alignment.label}`,
    direction: bull ? "bull" as const : "bear" as const, badge: `Wave ${r.wave} · ${r.maturity}`, score: r.confidence, grade: r.action,
    entry: ref, entryType: `${fmt(r.entry[0])} – ${fmt(r.entry[1])}`, entryNote: `Completed 4H close ${bull ? "above" : "below"} ₹${fmt(r.h4.trigger)} confirms; 1H refines entry.`,
    stop: r.stop, t1: r.t1, t2: r.t2, t3: r.t3, risk: +risk.toFixed(2), rr1: +(Math.abs(r.t1 - ref) / (risk || 1)).toFixed(2), rr2: +(Math.abs(r.t2 - ref) / (risk || 1)).toFixed(2),
    current: r.ltp ?? r.price, trigger: r.h4.trigger,
    stats: [["Weekly", r.weekly.dir ? `W${r.weekly.wave}${pc(r.weekly)}` : "—"], ["4H", `W${r.wave}${pc(r.h4)}`], ["1H", r.h1.dir ? `W${r.h1.wave}${pc(r.h1)}` : "—"], ["HTF target", fmt(r.htfTarget)]] as [string, string][],
    invalidates: `Price ${bull ? "below" : "above"} ₹${fmt(r.invalidation)} breaks the Elliott count (stop ₹${fmt(r.stop)})`,
    candleAt: r.asOf, filename: `ews-${r.symbol}`,
    chart: { candles: r.chart.candles, timeframe: "4H", points: r.chart.points, nextWave: `Wave ${r.wave}`, confidence: r.confidence },
    analysisDetails: {
      summary: r.context,
      snapshots: [{ label: "Weekly — context", lines: tfLines(r.weekly) }, { label: "4H — primary setup", lines: tfLines(r.h4) }, { label: "1H — entry refinement", lines: tfLines(r.h1) }],
      metrics: [["Wave confidence", `${r.confidence}/100`], ["Alignment", `${r.alignment.score}/15`], ["Maturity", r.maturity], ["R:R to T2", `1:${r.rr}`]] as [string, string][],
      sections: [
        { title: "Wave points (4H, completed candles)", items: r.h4.points.map(p => `Point ${p.label}: ₹${fmt(p.price)} · ${new Date(p.time).toLocaleDateString("en-IN")}`) },
        { title: "Elliott rule check", items: r.h4.rules.map(x => `${x.pass ? "✓" : "✕"} ${x.rule}`), tone: "bull" as const },
        { title: "Fibonacci & targets", items: [r.h4.fib, `T1 ₹${fmt(r.t1)} · T2 ₹${fmt(r.t2)} · T3 ₹${fmt(r.t3)}${r.htfTarget ? ` · Higher-TF ₹${fmt(r.htfTarget)}` : ""}`] },
        { title: "Primary vs alternate count", items: [`Primary: ${r.h4.label} (${r.confidence}/100), invalidation ₹${fmt(r.invalidation)}`, r.h4.alt ? `Alternate: ${r.h4.alt.label} (${r.h4.alt.conf}/100) — triggered beyond ₹${fmt(r.h4.alt.trigger)}` : "No alternate count"], tone: "warn" as const },
        { title: "Why this count", items: r.reasons },
        ...(r.conflict ? [{ title: "Conflict", items: [r.conflict], tone: "bear" as const }] : []),
      ],
      breakdown: [...r.h4.parts.map(p => ({ label: p.label, points: `${p.pts}/${p.max}`, note: p.note })), { label: "Multi-timeframe agreement", points: `${r.alignment.score}/15`, note: r.alignment.label }],
      note: "Wave confidence is a structural score, not a probability of profit. Elliott counts are probable interpretations — always respect the invalidation level.",
    },
  };
}

export function ElliottWaveStrike() {
  const scan = useServerFn(scanEws), status = useServerFn(fyersStatus);
  const [connected, setConnected] = useState(false);
  const [view, setView] = useState<"scan" | "memory">("scan");
  const [size, setSize] = useState("250");
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState({ done: 0, total: 0 });
  const [res, setRes] = useState<EwsResult[]>([]);
  const [failed, setFailed] = useState(0);
  const [dir, setDir] = useState("all");
  const [wave, setWave] = useState("all");
  const [tf, setTf] = useState("all");
  const [mat, setMat] = useState("all");
  const [seg, setSeg] = useState("all");
  const [onlyTrade, setOnlyTrade] = useState("trade");
  const [minConf, setMinConf] = useState(60);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<EwsResult | null>(null);
  const [mem, setMem] = useState<MemRec[]>([]);
  const stop = useRef(false), tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    status().then(s => setConnected(!!s.connected)).catch(() => {});
    try { setMem(JSON.parse(localStorage.getItem(MEM_KEY) ?? "[]")); setRes(JSON.parse(localStorage.getItem(RES_KEY) ?? "[]")); } catch { /* ignore */ }
  }, [status]);
  const saveMem = (m: MemRec[]) => { setMem(m); localStorage.setItem(MEM_KEY, JSON.stringify(m)); };

  function remember(found: EwsResult[]) {
    setMem(prev => {
      const next = [...prev];
      for (const r of found) {
        const price = r.ltp ?? r.price;
        const ex = next.find(m => m.original.symbol === r.symbol && !["INVALIDATED", "T3 HIT"].includes(m.status));
        if (ex) {
          ex.current = r; ex.status = statusOf(ex, r, price);
          const lastJ = ex.journey[ex.journey.length - 1];
          if (!lastJ || lastJ.label !== r.h4.label || lastJ.maturity !== r.maturity) ex.journey.push({ at: Date.now(), label: r.h4.label, maturity: r.maturity, price });
        } else if (r.tradeable && r.confidence >= 80) {
          const rec: MemRec = { id: `${r.symbol}-${r.direction}-${r.asOf}`, detectedAt: Date.now(), original: r, current: r, status: "WAITING", journey: [{ at: Date.now(), label: r.h4.label, maturity: r.maturity, price }] };
          rec.status = statusOf(rec, r, price); next.unshift(rec);
        }
      }
      localStorage.setItem(MEM_KEY, JSON.stringify(next));
      return next;
    });
  }

  async function run() {
    const list = UNI[size]!, items = list.map(s => ({ symbol: s, fno: FNO_SET.has(s) }));
    stop.current = false; setBusy(true); setRes([]); setFailed(0); setProg({ done: 0, total: items.length });
    const all: EwsResult[] = [];
    try {
      for (let i = 0; i < items.length && !stop.current; i += BATCH) {
        const r = await scan({ data: { items: items.slice(i, i + BATCH) } });
        if (r.error) { toast.error(r.error); break; }
        all.push(...r.results); setRes([...all]); setFailed(p => p + r.failed); remember(r.results);
        setProg({ done: Math.min(items.length, i + BATCH), total: items.length });
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { setBusy(false); localStorage.setItem(RES_KEY, JSON.stringify(all)); }
  }

  const tfOk = (r: EwsResult) => tf === "all" || (tf === "W" ? r.weekly.dir === r.direction : tf === "1H" ? r.h1.dir === r.direction : true);
  const shown = useMemo(() => res.filter(r =>
    r.confidence >= minConf && (onlyTrade === "all" || r.tradeable) && (dir === "all" || r.direction === dir) && (wave === "all" || String(r.wave) === wave)
    && (mat === "all" || r.maturity === mat) && (seg === "all" || (seg === "fno" ? r.fno : !r.fno)) && tfOk(r) && (!q || r.symbol.includes(q.toUpperCase())),
  ).sort((a, b) => b.rank - a.rank), [res, minConf, onlyTrade, dir, wave, mat, seg, tf, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = useMemo(() => res.filter(r => r.tradeable).sort((a, b) => b.rank - a.rank).slice(0, 6), [res]);
  const w3 = (m: string[]) => res.filter(r => r.wave === 3 && m.includes(r.maturity)).length;
  const cards: [string, string | number][] = [
    ["Stocks scanned", `${prog.done || 0} / ${UNI[size]!.length}`], ["Bullish impulses", res.filter(r => r.direction === "BULL").length], ["Bearish impulses", res.filter(r => r.direction === "BEAR").length],
    ["Wave 3 opportunities", res.filter(r => r.wave === 3).length], ["Wave 1 opportunities", res.filter(r => r.wave === 1).length], ["Wave 5 opportunities", res.filter(r => r.wave === 5).length], ["High confidence (≥80)", res.filter(r => r.confidence >= 80).length],
  ];
  const prevFound = open ? mem.filter(m => m.original.symbol === open.symbol && m.original.asOf !== open.asOf) : [];
  /** Decision-first memory groups: ACT NOW first, then WAITING, then finished. */
  const groups = useMemo(() => {
    const g = { active: [] as MemRec[], waiting: [] as MemRec[], done: [] as MemRec[], closed: [] as MemRec[] };
    for (const m of mem) {
      if (m.status === "ACTIVE") g.active.push(m);
      else if (m.status === "WAITING") g.waiting.push(m);
      else if (m.status.includes("HIT")) g.done.push(m);
      else g.closed.push(m);
    }
    const byRank = (a: MemRec, b: MemRec) => b.original.rank - a.original.rank;
    g.active.sort(byRank); g.waiting.sort(byRank); g.done.sort(byRank); g.closed.sort(byRank);
    return g;
  }, [mem]);
  /** One plain-English decision line per remembered setup. */
  const decide = (m: MemRec): string => {
    const o = m.original, bull = o.direction === "BULL";
    switch (m.status) {
      case "ACTIVE": return `ACT NOW — entry is live. Enter ${fmt(o.entry[0])}–${fmt(o.entry[1])}, stop ₹${fmt(o.stop)}, first target ₹${fmt(o.t1)}.`;
      case "WAITING": return `WAIT — do nothing yet. Enter only on a completed 4H close ${bull ? "above" : "below"} ₹${fmt(o.h4.trigger)}.`;
      case "T1 HIT": return `BOOK PARTIAL — target 1 reached. Move stop to entry; next target ₹${fmt(o.t2)}.`;
      case "T2 HIT": return `BOOK MORE — target 2 reached. Trail the rest toward ₹${fmt(o.t3)}.`;
      case "T3 HIT": return `DONE — all targets reached. Trade complete, no action left.`;
      case "INVALIDATED": return `EXIT — the wave count is broken. Do not re-enter on this count.`;
      default: return `RECLASSIFIED — the wave structure changed. Review the new count before acting.`;
    }
  };
  const decideCls = (s: MemStatus) => s === "ACTIVE" ? "border-bull/40 bg-bull/10" : s === "WAITING" ? "border-gold/40 bg-gold/10" : s.includes("HIT") ? "border-bull/30 bg-bull/5" : "border-bear/40 bg-bear/10";

  const sel = (v: string, on: (v: string) => void, opts: [string, string][], w = "w-36") => (
    <Select value={v} onValueChange={on}><SelectTrigger className={`h-8 ${w}`}><SelectValue /></SelectTrigger>
      <SelectContent>{opts.map(([a, b]) => <SelectItem key={a} value={a}>{b}</SelectItem>)}</SelectContent></Select>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h2 className="text-lg font-semibold">Elliott Wave Strike</h2>
          <p className="text-xs text-muted-foreground">“Trade the Impulse. Track the Wave. Follow the Structure.” · Weekly context → 4H setup → 1H entry · impulsive waves only</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Badge variant="outline" className={connected ? "border-bull/30 bg-bull/15 text-bull" : "border-bear/30 bg-bear/15 text-bear"}>{connected ? "Fyers live" : "Fyers not connected"}</Badge>
          <Button asChild variant="outline" size="sm"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Reconnect Fyers" : "Connect Fyers"}</a></Button>
        </div>
      </div>

      <div className="flex gap-2">
        <Button size="sm" variant={view === "scan" ? "default" : "outline"} onClick={() => setView("scan")}>Scanner</Button>
        <Button size="sm" variant={view === "memory" ? "default" : "outline"} onClick={() => setView("memory")}>Elliott Wave Memory ({mem.length})</Button>
      </div>

      {view === "scan" && (<>
        <div className="flex flex-wrap items-center gap-2">
          {sel(size, setSize, [["250", `${FNO_STOCKS.length} F&O`], ["500", "500 stocks"], ["1000", "1,000 stocks"]])}
          {busy
            ? <Button size="sm" variant="destructive" onClick={() => { stop.current = true; }}>Stop ({prog.done}/{prog.total})</Button>
            : <Button size="sm" onClick={() => void run()}><RefreshCw className="mr-1.5 h-4 w-4" />Scan {UNI[size]!.length.toLocaleString()} stocks</Button>}
          {busy && <Loader2 className="h-4 w-4 animate-spin text-gold" />}
          {failed > 0 && <span className="text-xs text-muted-foreground">{failed} skipped (data unavailable)</span>}
          <div className="ml-auto"><ExportButtons targetRef={tableRef} rows={() => shown.map(rowOf)} filename="elliott-wave-strike" sheet="Elliott Wave Strike" /></div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {cards.map(([l, v]) => <div key={l} className="rounded-md border border-border bg-panel p-2"><div className="text-[10px] uppercase text-muted-foreground">{l}</div><div className="font-mono text-lg font-bold">{v}</div></div>)}
        </div>

        {res.length > 0 && <div className="rounded-md border border-gold/30 bg-panel p-3">
          <div className="mb-2 text-[11px] uppercase text-gold">Wave 3 opportunities</div>
          <div className="flex flex-wrap gap-2 text-xs">
            {([["EARLY WAVE 3", ["EARLY"]], ["CONFIRMED WAVE 3", ["CONFIRMED"]], ["DEVELOPING WAVE 3", ["DEVELOPING"]], ["EXTENDED WAVE 3", ["MATURE", "LATE"]]] as [string, string[]][]).map(([l, m]) =>
              <Button key={l} size="sm" variant="outline" className="h-7" onClick={() => { setWave("3"); setMat(m.length === 1 ? m[0]! : "MATURE"); setOnlyTrade("all"); }}>{l}: <b className="ml-1">{w3(m)}</b></Button>)}
          </div>
        </div>}

        {top.length > 0 && <div className="space-y-2">
          <div className="text-[11px] uppercase text-gold">Top impulsive wave opportunities</div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {top.map(r => <button key={r.symbol} onClick={() => setOpen(r)} className="rounded-md border border-border bg-panel p-3 text-left text-xs hover:border-gold/50">
              <div className="flex items-center justify-between"><b className="text-sm">{r.symbol}</b><span className={dirCls(r.direction)}>{r.direction} · Wave {r.wave}</span></div>
              <div className="text-muted-foreground">{r.alignment.label}</div>
              <div className="mt-1 font-mono">Entry {fmt(r.entry[0])}–{fmt(r.entry[1])} · SL {fmt(r.stop)} · T2 {fmt(r.t2)}</div>
              <div className="mt-1 flex gap-2"><Badge variant="outline" className={matCls(r.maturity)}>{r.maturity}</Badge><span>Conf {r.confidence}</span></div>
            </button>)}
          </div>
        </div>}

        <div className="flex flex-wrap items-center gap-2">
          {sel(dir, setDir, [["all", "Both directions"], ["BULL", "Bullish"], ["BEAR", "Bearish"]])}
          {sel(wave, setWave, [["all", "All impulses"], ["1", "Wave 1"], ["3", "Wave 3"], ["5", "Wave 5"]])}
          {sel(tf, setTf, [["all", "Any timeframe"], ["W", "Weekly agrees"], ["4H", "4H impulse"], ["1H", "1H agrees"]])}
          {sel(mat, setMat, [["all", "Any maturity"], ["EARLY", "Early"], ["DEVELOPING", "Developing"], ["CONFIRMED", "Confirmed"], ["MATURE", "Mature"], ["LATE", "Late"]])}
          {sel(seg, setSeg, [["all", "F&O + Non-F&O"], ["fno", "F&O"], ["non", "Non-F&O"]])}
          {sel(onlyTrade, setOnlyTrade, [["trade", "Tradeable only"], ["all", "Include wait/conflict"]], "w-44")}
          <div className="flex items-center gap-1 text-xs">Min conf <Input type="number" className="h-8 w-16" value={minConf} onChange={e => setMinConf(Number(e.target.value) || 0)} /></div>
          <Input placeholder="Search symbol" className="h-8 w-36" value={q} onChange={e => setQ(e.target.value)} />
        </div>

        <div ref={tableRef} className="overflow-x-auto rounded-md border border-border bg-panel">
          <table className="w-full text-xs">
            <thead className="text-[10px] uppercase text-muted-foreground"><tr className="border-b border-border">
              {["Stock", "Price", "Wave / category", "Weekly", "4H", "1H", "Maturity", "Conf", "Entry", "Stop", "T1 / T2 / T3", "Action", ""].map(h => <th key={h} className="px-2 py-2 text-left">{h}</th>)}
            </tr></thead>
            <tbody>
              {shown.map(r => <tr key={r.symbol} className="cursor-pointer border-b border-border/50 hover:bg-muted/30" onClick={() => setOpen(r)}>
                <td className="px-2 py-1.5"><b>{r.symbol}</b> <Badge variant="outline" className={r.fno ? "border-gold/30 text-gold" : "text-muted-foreground"}>{r.fno ? "F&O" : "Non-F&O"}</Badge></td>
                <td className="px-2 font-mono">{fmt(r.ltp ?? r.price)}{r.ltpChg != null && <div className={r.ltpChg >= 0 ? "text-bull" : "text-bear"}>{r.ltpChg >= 0 ? "+" : ""}{r.ltpChg}%</div>}</td>
                <td className={`px-2 ${dirCls(r.direction)}`}><b>Wave {r.wave}</b><div className="text-[10px]">{r.category}</div></td>
                <td className={`px-2 ${dirCls(r.weekly.dir)}`}>{r.weekly.dir ? `${r.weekly.dir} W${r.weekly.wave}${pc(r.weekly)}` : "—"}</td>
                <td className={`px-2 ${dirCls(r.h4.dir)}`}>{r.h4.dir} W{r.h4.wave}{pc(r.h4)}</td>
                <td className={`px-2 ${dirCls(r.h1.dir)}`}>{r.h1.dir ? `${r.h1.dir} W${r.h1.wave}${pc(r.h1)}` : "—"}</td>
                <td className="px-2"><Badge variant="outline" className={matCls(r.maturity)}>{r.maturity}</Badge></td>
                <td className="px-2 font-mono font-bold">{r.confidence}</td>
                <td className="px-2 font-mono">{fmt(r.entry[0])}–{fmt(r.entry[1])}</td>
                <td className="px-2 font-mono text-bear">{fmt(r.stop)}</td>
                <td className="px-2 font-mono text-bull">{fmt(r.t1)} / {fmt(r.t2)} / {fmt(r.t3)}</td>
                <td className={`px-2 font-semibold ${actCls(r.action)}`}>{r.action}</td>
                <td className="px-2"><Button size="sm" variant="ghost" className="h-7" onClick={e => { e.stopPropagation(); void downloadXlsx([rowOf(r)], `ews-${r.symbol}-${stamp()}`, r.symbol); }}>xlsx</Button></td>
              </tr>)}
              {!shown.length && <tr><td colSpan={13} className="p-6 text-center text-muted-foreground">{busy ? "Scanning…" : "No impulsive setups yet. Connect Fyers and start a scan — no count is forced where structure is unclear."}</td></tr>}
            </tbody>
          </table>
        </div>
      </>)}

      {view === "memory" && (<div className="space-y-4">
        <p className="text-xs text-muted-foreground">Only high-conviction setups (confidence ≥80) are remembered on this device. Each new scan updates their status. Work top to bottom: act on ACT NOW first, wait on the rest.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([["ACT NOW", groups.active.length, "text-bull"], ["WAITING FOR TRIGGER", groups.waiting.length, "text-gold"], ["TARGETS HIT", groups.done.length, "text-bull"], ["CLOSED / BROKEN", groups.closed.length, "text-bear"]] as [string, number, string][]).map(([l, n, c]) =>
            <div key={l} className="rounded-md border border-border bg-panel p-2"><div className="text-[10px] uppercase text-muted-foreground">{l}</div><div className={`font-mono text-lg font-bold ${c}`}>{n}</div></div>)}
        </div>
        {([
          ["ACT NOW — entry is live", groups.active],
          ["WAITING — enter only at the trigger", groups.waiting],
          ["TARGETS HIT — book profits", groups.done],
          ["CLOSED — invalidated or reclassified", groups.closed],
        ] as [string, MemRec[]][]).map(([title, list]) => list.length > 0 && (
          <div key={title} className="space-y-2">
            <div className="text-[11px] uppercase text-gold">{title} ({list.length})</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {list.map(m => { const o = m.original, bull = o.direction === "BULL"; return (
                <div key={m.id} className={`rounded-md border p-3 text-xs ${decideCls(m.status)}`}>
                  <div className="flex items-center justify-between gap-2">
                    <button className="text-sm font-bold underline-offset-2 hover:underline" onClick={() => setOpen(m.current)}>{o.symbol}</button>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className={m.status === "INVALIDATED" || m.status === "RECLASSIFIED" ? "text-bear" : m.status.includes("HIT") || m.status === "ACTIVE" ? "text-bull" : "text-gold"}>{m.status}</Badge>
                      <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => saveMem(mem.filter(x => x.id !== m.id))} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </div>
                  <div className={dirCls(o.direction)}>{bull ? "Bullish" : "Bearish"} Wave {o.wave} · {o.maturity} · Confidence {o.confidence}/100</div>
                  <div className="mt-1 font-semibold">{decide(m)}</div>
                  <div className="mt-1 font-mono text-muted-foreground">Entry {fmt(o.entry[0])}–{fmt(o.entry[1])} · SL {fmt(o.stop)} · T1 {fmt(o.t1)} · T2 {fmt(o.t2)} · T3 {fmt(o.t3)}</div>
                  <div className="mt-1 text-[10px] text-muted-foreground">Detected {new Date(m.detectedAt).toLocaleDateString("en-IN")} · Now: {m.current.h4.label}{m.journey.length > 1 ? ` · Journey: ${m.journey.map(j => j.maturity).join(" → ")}` : ""}</div>
                </div>); })}
            </div>
          </div>
        ))}
        {!mem.length && <div className="rounded-md border border-border bg-panel p-6 text-center text-xs text-muted-foreground">No remembered setups yet. Run a scan — only confidence ≥80 tradeable setups are saved here.</div>}
        {mem.length > 0 && <Button size="sm" variant="outline" onClick={() => saveMem([])}>Clear memory</Button>}
      </div>)}

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          {open && <>
            <DialogHeader><DialogTitle>{open.symbol} — {open.category}</DialogTitle></DialogHeader>
            <TradePoster d={posterOf(open)} />
            {prevFound.length > 0 && <div className="rounded-md border border-gold/30 p-3 text-xs">
              <div className="mb-1 uppercase text-gold">Previous wave setup found</div>
              {prevFound.map(m => <div key={m.id}>{new Date(m.detectedAt).toLocaleDateString("en-IN")}: {m.original.h4.label} → now {m.current.h4.label} · {m.status}</div>)}
            </div>}
            <div className="grid gap-2 sm:grid-cols-3"><TfCard w={open.weekly} /><TfCard w={open.h4} /><TfCard w={open.h1} /></div>
            <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => void downloadXlsx([rowOf(open)], `ews-${open.symbol}-${stamp()}`, open.symbol)}>Download Excel</Button></div>
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
