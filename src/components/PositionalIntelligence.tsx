import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Plug, RefreshCw, SquareCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { scanPti, trackPtiOutcomes, type PtiResult, type Outcome } from "@/lib/pti.functions";
import { ACTIONS, DEFAULT_PTI_CONFIG, type PtiConfig, type PtiWeights } from "@/lib/pti-scan";
import { fyersStatus } from "@/lib/obo.functions";
import { FNO_STOCKS } from "@/lib/fno-universe";
import { PA_UNIVERSE_500 } from "@/lib/pa-universe";
import { NSE_ALL } from "@/lib/nse-all";
import { ExportButtons } from "@/components/ExportButtons";
import { TradePoster } from "@/components/TradePoster";
import { PtiPosterEvidence } from "@/components/PtiPosterEvidence";
import { downloadXlsx, stamp } from "@/lib/exporters";
import { parsePtiResults, parsePtiMemory, writePtiStorage, type PtiMemoryRecord } from "@/lib/pti-storage";

const BATCH = 10;
const FNO_SET = new Set<string>(FNO_STOCKS);
const UNIVERSE = Array.from(new Set([...FNO_STOCKS, ...PA_UNIVERSE_500, ...NSE_ALL]))
  .filter(s => !s.startsWith("NIFTY") && !["SENSEX", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY"].includes(s)).slice(0, 1000);
const fmt = (x: number | null | undefined) => (x == null ? "—" : x.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const zone = (z: [number, number] | null) => (z ? `${fmt(z[0])} – ${fmt(z[1])}` : "—");
const MEM_KEY = "pti-memory", RES_KEY = "pti-results";

type Life = "DETECTED" | "CONFIRMED" | "ENTERED" | "ACTIVE" | "TARGET / MOMENTUM" | "WEAKENING" | "EXITED" | "INVALIDATED";
const LIFE: Life[] = ["DETECTED", "CONFIRMED", "ENTERED", "ACTIVE", "TARGET / MOMENTUM", "WEAKENING", "EXITED", "INVALIDATED"];
type MemRec = PtiMemoryRecord;

const actCls = (a: string) => a.startsWith("ENTER") ? "border-bull/30 bg-bull/15 text-bull" : a === "INVALIDATED" ? "border-bear/30 bg-bear/15 text-bear" : a.startsWith("WAIT") ? "border-gold/30 bg-gold/15 text-gold" : "text-muted-foreground";
const dirCls = (d: string) => (d === "BULL" ? "text-bull" : "text-bear");
const pctCls = (x: number | null | undefined) => (x == null ? "" : x >= 0 ? "text-bull" : "text-bear");
const strategyOf = (r: PtiResult) => r.emaS.state.includes("EXPANSION") ? "EMA SQUEEZE" : r.emaS.state.includes("CROSS") ? "EMA CROSSOVER" : r.entry.type.includes("BREAK") && r.entry.highVol ? "BREAKOUT + VOLUME" : r.entry.type.includes("REVERSAL") ? "SUPPORT REVERSAL" : r.divergence.type !== "None" ? "DIVERGENCE" : r.pattern ? "CHART PATTERN" : "TIDE + WAVE";
const cardPlan = (r: PtiResult) => {
  const entry = r.direction === "BULL" ? r.plan.entryHi : r.plan.entryLo;
  const risk = Math.abs(entry - r.plan.invalidation);
  const sign = r.direction === "BULL" ? 1 : -1;
  const structuralR = (r.plan.target - entry) * sign / (risk || 1);
  const t1 = structuralR >= 0.5 && structuralR < 2 ? r.plan.target : entry + sign * risk;
  return { entry, risk, t1, t2: entry + sign * 2 * risk, rr1: Math.abs(t1 - entry) / (risk || 1) };
};

const rowOf = (r: PtiResult) => ({
  Symbol: r.symbol, Segment: r.fno ? "F&O" : "Non-F&O", Direction: r.direction, "Setup score": r.score, Grade: r.grade, Action: r.action, "Final context": r.context, Conflict: r.conflict ?? "",
  "Live price": r.ltp ?? "", "4H close": r.price,
  "TIDE state": r.tide.state, "Weekly MACD": r.tide.macd, "Weekly signal": r.tide.signal, "Weekly hist": r.tide.hist, "TIDE note": r.tide.note,
  "WAVE state": r.wave.state, "Stoch %K": r.wave.k, "Stoch %D": r.wave.d, "WAVE transition": r.wave.transition, "Daily RSI": r.wave.rsi, "RSI state": r.wave.rsiState, "WAVE+RSI": r.wave.combo,
  "Entry type": r.entry.type, "Entry TF": r.entry.tf, Support: zone(r.entry.support), Resistance: zone(r.entry.resistance), Candle: r.entry.candle, "Volume x": r.entry.volRatio,
  "EMA state": r.emaS.state, "EMA 5": r.emaS.e5, "EMA 13": r.emaS.e13, "EMA 26": r.emaS.e26, "EMA spread %": r.emaS.spreadPct,
  Divergence: r.divergence.type, "Div indicator": r.divergence.indicator, "Div points": r.divergence.points, "Div status": r.divergence.status,
  Pattern: r.pattern?.name ?? "", "Entry zone": `${fmt(r.plan.entryLo)} – ${fmt(r.plan.entryHi)}`, Invalidation: r.plan.invalidation, "Target ref": r.plan.target, "2R": r.plan.t2, "R:R": r.plan.rr,
  Confirmation: r.plan.confirmation, "Score breakdown": r.breakdown.map(b => `${b.label} ${b.pts}/${b.max}`).join("; "), Reasons: r.reasons.join(" | "), "Candle time": new Date(r.asOf).toLocaleString("en-IN"),
});

function MacdMini({ s }: { s: { m: number; s: number; h: number }[] }) {
  const W = 300, H = 70, vals = s.flatMap(x => [x.m, x.s, x.h]).filter(Number.isFinite);
  const mx = Math.max(...vals.map(Math.abs), 1e-9), y = (v: number) => H / 2 - (v / mx) * (H / 2 - 4), bw = W / s.length;
  const path = (k: "m" | "s") => s.map((x, i) => `${i ? "L" : "M"}${(i + 0.5) * bw},${y(x[k])}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-20 w-full rounded border bg-muted/20">
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="currentColor" className="text-muted-foreground" strokeDasharray="2 3" strokeWidth={0.5} />
      {s.map((x, i) => <rect key={i} x={i * bw + 1} width={bw - 2} y={Math.min(y(x.h), H / 2)} height={Math.abs(y(x.h) - H / 2)} fill={x.h >= 0 ? "var(--bull)" : "var(--bear)"} opacity={0.5} />)}
      <path d={path("m")} fill="none" stroke="var(--gold)" strokeWidth={1.5} />
      <path d={path("s")} fill="none" stroke="var(--muted-foreground)" strokeWidth={1} />
    </svg>
  );
}

export function PositionalIntelligence() {
  const scan = useServerFn(scanPti), track = useServerFn(trackPtiOutcomes), status = useServerFn(fyersStatus);
  const [connected, setConnected] = useState(false);
  const [view, setView] = useState<"scan" | "memory">("scan");
  const [size, setSize] = useState(250);
  const [cfg, setCfg] = useState<PtiConfig>(DEFAULT_PTI_CONFIG);
  const [showCfg, setShowCfg] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState({ done: 0, total: 0 });
  const [res, setRes] = useState<PtiResult[]>([]);
  const [failed, setFailed] = useState(0);
  const [dir, setDir] = useState<"all" | "BULL" | "BEAR">("all");
  const [minScore, setMinScore] = useState(60);
  const [act, setAct] = useState("all");
  const [tideF, setTideF] = useState("all");
  const [emaF, setEmaF] = useState("all");
  const [entF, setEntF] = useState("all");
  const [seg, setSeg] = useState<"all" | "fno" | "non">("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<PtiResult | null>(null);
  const [mem, setMem] = useState<MemRec[]>([]);
  const [memF, setMemF] = useState("all");
  const [tracking, setTracking] = useState(false);
  const stop = useRef(false), tableRef = useRef<HTMLDivElement>(null), memRef = useRef<HTMLDivElement>(null);
  const storageWarned = useRef(false);
  const persist = (key: string, rows: unknown[]) => {
    let saved = false;
    try { saved = writePtiStorage(localStorage, key, rows); } catch { /* storage can be unavailable */ }
    if (!saved && !storageWarned.current) {
      storageWarned.current = true;
      toast.warning("Device storage is full or unavailable. Results remain visible, but this scan may not be saved.");
    }
  };

  useEffect(() => {
    status().then(s => setConnected(!!s.connected)).catch(() => {});
    try {
      const memory = parsePtiMemory(localStorage.getItem(MEM_KEY));
      const results = parsePtiResults(localStorage.getItem(RES_KEY));
      setMem(memory.rows); setRes(results.rows);
      if (memory.skipped || results.skipped) toast.warning("Some older saved setups are incomplete and cannot be displayed. Run a fresh scan; the original saved data has not been deleted.");
    } catch { /* keep the scanner usable when device storage is unavailable */ }
  }, [status]);
  const saveMem = (m: MemRec[]) => { setMem(m); persist(MEM_KEY, m); };

  function remember(found: PtiResult[]) {
    setMem(prev => {
      const next = [...prev];
      for (const r of found.filter(x => x.score >= 80)) {
        const dup = next.find(m => m.r.symbol === r.symbol && m.r.direction === r.direction && Math.abs(m.r.asOf - r.asOf) < 4 * 3600_000);
        if (dup) continue;
        next.unshift({ id: `${r.symbol}-${r.direction}-${r.asOf}`, detectedAt: Date.now(), life: r.action.startsWith("ENTER") ? "CONFIRMED" : "DETECTED", r });
      }
      persist(MEM_KEY, next);
      return next;
    });
  }

  async function run() {
    const items = UNIVERSE.slice(0, size).map(s => ({ symbol: s, fno: FNO_SET.has(s) }));
    stop.current = false; setBusy(true); setRes([]); setFailed(0); setProg({ done: 0, total: items.length });
    const all: PtiResult[] = [];
    try {
      for (let i = 0; i < items.length && !stop.current; i += BATCH) {
        const r = await scan({ data: { items: items.slice(i, i + BATCH), config: cfg } });
        if (r.error) { toast.error(r.error); break; }
        all.push(...r.results); setRes([...all]); setFailed(p => p + r.failed); remember(r.results);
        setProg({ done: Math.min(items.length, i + BATCH), total: items.length });
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { setBusy(false); persist(RES_KEY, all); }
  }

  async function updateOutcomes() {
    if (!mem.length) return; setTracking(true);
    try {
      const out: Record<string, Outcome> = {};
      for (let i = 0; i < mem.length; i += 15) {
        const r = await track({ data: { items: mem.slice(i, i + 15).map(m => ({ id: m.id, symbol: m.r.symbol, at: m.r.asOf, price: m.r.ltp ?? m.r.price, dir: m.r.direction, invalidation: m.r.plan.invalidation })) } });
        if (r.error) { toast.error(r.error); break; }
        Object.assign(out, r.outcomes);
      }
      saveMem(mem.map(m => {
        const o = out[m.id]; if (!o) return m;
        let life = m.life;
        if (o.invalidated && life !== "EXITED") life = "INVALIDATED";
        else if (["ENTERED", "ACTIVE", "CONFIRMED", "DETECTED"].includes(life) && Math.abs(m.r.plan.target - m.r.price) / m.r.price * 100 <= o.mfe) life = "TARGET / MOMENTUM";
        return { ...m, outcome: o, life, updatedAt: Date.now() };
      }));
      toast.success("Setup outcomes updated");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Update failed"); }
    finally { setTracking(false); }
  }

  const shown = useMemo(() => res.filter(r =>
    r.score >= minScore && (dir === "all" || r.direction === dir) && (act === "all" || r.action === act) && (seg === "all" || (seg === "fno" ? r.fno : !r.fno))
    && (tideF === "all" || r.tide.state === tideF) && (emaF === "all" || r.emaS.state.includes(emaF)) && (entF === "all" || r.entry.type === entF) && (!q || r.symbol.includes(q.toUpperCase())),
  ).sort((a, b) => b.score - a.score), [res, minScore, dir, act, seg, tideF, emaF, entF, q]);
  const top = useMemo(() => [...res].filter(r => r.action === "ENTER / CONFIRMED").sort((a, b) => b.score - a.score).slice(0, 8), [res]);

  const memShown = mem.filter(m => memF === "all" ? true : memF === "ACTIVE" ? ["ENTERED", "ACTIVE", "TARGET / MOMENTUM"].includes(m.life) : memF === "WAITING" ? m.life === "DETECTED" : memF === "HIGH" ? m.r.score >= 85 : m.life === memF);
  const record = useMemo(() => {
    const groups: Record<string, MemRec[]> = {};
    mem.filter(m => m.outcome && m.outcome.r10 != null).forEach(m => { (groups[strategyOf(m.r)] ??= []).push(m); });
    return Object.entries(groups).map(([k, a]) => ({
      k, n: a.length, win: Math.round((a.filter(m => (m.outcome!.r10 ?? 0) > 0).length / a.length) * 100),
      avg10: +(a.reduce((s, m) => s + (m.outcome!.r10 ?? 0), 0) / a.length).toFixed(2),
      mfe: +(a.reduce((s, m) => s + m.outcome!.mfe, 0) / a.length).toFixed(2), mae: +(a.reduce((s, m) => s + m.outcome!.mae, 0) / a.length).toFixed(2),
      inv: Math.round((a.filter(m => m.outcome!.invalidated).length / a.length) * 100),
    }));
  }, [mem]);
  const prev = open ? mem.filter(m => m.r.symbol === open.symbol && m.r.asOf !== open.asOf) : [];

  const setW = (k: keyof PtiWeights, v: number) => setCfg(c => ({ ...c, weights: { ...c.weights, [k]: v } }));
  const sel = (v: string, on: (v: string) => void, opts: [string, string][], w = "w-40") => (
    <Select value={v} onValueChange={on}><SelectTrigger className={`h-8 ${w}`}><SelectValue /></SelectTrigger>
      <SelectContent>{opts.map(([a, b]) => <SelectItem key={a} value={a}>{b}</SelectItem>)}</SelectContent></Select>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h2 className="text-lg font-semibold">Positional Trade Intelligence</h2>
          <p className="text-xs text-muted-foreground">TIDE (weekly MACD) → WAVE (daily Stoch 14,3,3 + RSI) → ENTRY (4H/1H) → EMA 5/13/26 (4H) → TRADE CONTEXT</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Badge variant="outline" className={connected ? "border-bull/30 bg-bull/15 text-bull" : "border-bear/30 bg-bear/15 text-bear"}>{connected ? "Fyers live" : "Fyers not connected"}</Badge>
          <Button asChild variant="outline" size="sm"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Reconnect Fyers" : "Connect Fyers"}</a></Button>
        </div>
      </div>

      <div className="flex gap-2">
        <Button size="sm" variant={view === "scan" ? "default" : "outline"} onClick={() => setView("scan")}>Scanner</Button>
        <Button size="sm" variant={view === "memory" ? "default" : "outline"} onClick={() => setView("memory")}>My Setup Memory ({mem.length})</Button>
      </div>

      {view === "scan" && (<>
        <div className="flex flex-wrap items-center gap-2">
          {sel(String(size), v => setSize(Number(v)), [["250", "250 stocks"], ["500", "500 stocks"], ["1000", "1,000 stocks"]], "w-36")}
          {busy
            ? <Button size="sm" variant="destructive" onClick={() => { stop.current = true; }}>Stop ({prog.done}/{prog.total})</Button>
            : <Button size="sm" onClick={() => void run()}><RefreshCw className="mr-1.5 h-4 w-4" />Scan {size.toLocaleString()} stocks</Button>}
          {busy && <Loader2 className="h-4 w-4 animate-spin text-gold" />}
          <Button size="sm" variant="ghost" onClick={() => setShowCfg(s => !s)}>{showCfg ? "Hide" : "Settings"} (weights, squeeze, volume)</Button>
          <span className="text-[11px] text-muted-foreground">F&O first, then Nifty 500, then other NSE · ~1 s per stock</span>
        </div>
        {showCfg && (
          <div className="grid gap-2 rounded border p-3 text-xs sm:grid-cols-5">
            <label className="space-y-1"><span>EMA squeeze &lt; % of price</span><Input type="number" step={0.1} className="h-8" value={cfg.squeezePct} onChange={e => setCfg(c => ({ ...c, squeezePct: Math.max(0.1, Number(e.target.value) || 1) }))} /></label>
            <label className="space-y-1"><span>High volume ≥ × average</span><Input type="number" step={0.1} className="h-8" value={cfg.volMult} onChange={e => setCfg(c => ({ ...c, volMult: Math.max(1, Number(e.target.value) || 1.5) }))} /></label>
            {(Object.keys(cfg.weights) as (keyof PtiWeights)[]).map(k => (
              <label key={k} className="space-y-1"><span className="capitalize">{k} weight</span><Input type="number" className="h-8" value={cfg.weights[k]} onChange={e => setW(k, Math.max(0, Number(e.target.value) || 0))} /></label>
            ))}
            <div className="flex items-end gap-2 sm:col-span-2"><span>Total {Object.values(cfg.weights).reduce((a, b) => a + b, 0)} (score is normalised to 100)</span><Button size="sm" variant="outline" onClick={() => setCfg(DEFAULT_PTI_CONFIG)}>Reset</Button></div>
          </div>
        )}

        {top.length > 0 && (
          <div className="rounded border border-gold/30 p-2">
            <p className="mb-1 text-xs font-semibold text-gold">TOP POSITIONAL SETUPS (confirmed)</p>
            <div className="flex flex-wrap gap-2">{top.map(r => (
              <button key={r.symbol} onClick={() => setOpen(r)} className="rounded border px-2 py-1 text-xs hover:bg-muted/40"><b className={dirCls(r.direction)}>{r.symbol}</b> · {r.score} · {r.entry.type}</button>
            ))}</div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {sel(dir, v => setDir(v as typeof dir), [["all", "Bull + Bear"], ["BULL", "Bullish"], ["BEAR", "Bearish"]], "w-32")}
          {sel(String(minScore), v => setMinScore(Number(v)), [["0", "Any score"], ["60", "Score ≥ 60"], ["70", "Score ≥ 70"], ["80", "Score ≥ 80"]], "w-32")}
          {sel(act, setAct, [["all", "All actions"], ...ACTIONS.map(a => [a, a] as [string, string])])}
          {sel(tideF, setTideF, [["all", "All TIDE"], ...["TIDE STRONG BULLISH", "TIDE BULLISH", "TIDE BULLISH EARLY CHANGE", "TIDE NEUTRAL", "TIDE BEARISH EARLY CHANGE", "TIDE BEARISH", "TIDE STRONG BEARISH"].map(a => [a, a] as [string, string])], "w-52")}
          {sel(emaF, setEmaF, [["all", "All EMA"], ["SQUEEZE", "Squeeze"], ["CROSS", "Crossover"], ["EXPANSION", "Expansion"], ["VOLUME", "+ Candle + Volume"]], "w-40")}
          {sel(entF, setEntF, [["all", "All entries"], ...["BREAKOUT", "BREAKOUT RETEST", "SUPPORT REVERSAL", "EMA MOMENTUM ENTRY", "BREAKDOWN", "BREAKDOWN RETEST", "RESISTANCE REJECTION", "NONE"].map(a => [a, a] as [string, string])], "w-44")}
          {sel(seg, v => setSeg(v as typeof seg), [["all", "F&O + Non-F&O"], ["fno", "F&O only"], ["non", "Non-F&O only"]], "w-36")}
          <Input className="h-8 w-36" placeholder="Search symbol" value={q} onChange={e => setQ(e.target.value)} />
          <span className="text-xs text-muted-foreground">{shown.length} setups</span>
          <div className="ml-auto"><ExportButtons targetRef={tableRef} rows={() => shown.map(rowOf)} filename="positional-intelligence" sheet="Positional" /></div>
        </div>

        <div ref={tableRef} className="overflow-x-auto rounded border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>{["Symbol", "Side", "Score", "Action", "TIDE", "WAVE (K / RSI)", "Entry", "EMA 4H", "Div", "Pattern", "Price", "Inval.", "Target", ""].map(h => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.symbol} className="cursor-pointer border-t hover:bg-muted/30" onClick={() => setOpen(r)}>
                  <td className="px-2 py-1.5 font-semibold">{r.symbol} <Badge variant="outline" className={r.fno ? "ml-1 border-gold/30 bg-gold/15 text-gold" : "ml-1 text-muted-foreground"}>{r.fno ? "F&O" : "Non-F&O"}</Badge>{r.conflict && <div className="text-[10px] text-gold">{r.conflict}</div>}</td>
                  <td className={`px-2 font-semibold ${dirCls(r.direction)}`}>{r.direction}</td>
                  <td className="px-2 font-mono">{r.score}<div className="text-[10px] text-muted-foreground">{r.grade.split(" ")[0]}</div></td>
                  <td className="px-2"><Badge variant="outline" className={actCls(r.action)}>{r.action}</Badge></td>
                  <td className="px-2 text-[11px]">{r.tide.state.replace("TIDE ", "")}</td>
                  <td className="px-2 text-[11px]">{r.wave.state}<div className="font-mono text-muted-foreground">{r.wave.k} / {r.wave.rsi}</div></td>
                  <td className="px-2 text-[11px]">{r.entry.type}<div className="text-muted-foreground">{r.entry.tf} · {r.entry.volRatio}× vol</div></td>
                  <td className="px-2 text-[11px]">{r.emaS.state}</td>
                  <td className="px-2 text-[11px]">{r.divergence.type}</td>
                  <td className="px-2 text-[11px]">{r.pattern?.name ?? "—"}</td>
                  <td className="px-2 font-mono">{fmt(r.ltp ?? r.price)}{r.ltp != null && <span className={`ml-1 text-[10px] ${pctCls(r.ltpChg)}`}>LIVE</span>}</td>
                  <td className="px-2 font-mono text-bear">{fmt(r.plan.invalidation)}</td>
                  <td className="px-2 font-mono text-bull">{fmt(r.plan.target)}</td>
                  <td className="px-2"><Button size="sm" variant="ghost" className="h-7" onClick={e => { e.stopPropagation(); void downloadXlsx([rowOf(r)], `pti-${r.symbol}-${stamp()}`, r.symbol); }}>Excel</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p className="py-6 text-center text-xs text-muted-foreground">{busy ? "Scanning…" : "Run a scan to see positional setups."}</p>}
        </div>
        {failed > 0 && <p className="text-[11px] text-muted-foreground">{failed} symbols skipped (not enough history or fetch error).</p>}
        <p className="text-[11px] text-muted-foreground">The score is a setup confidence score, not a probability. Technical analysis only — no guaranteed returns.</p>
      </>)}

      {view === "memory" && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Every setup scoring 80+ is saved here automatically (on this device). Update outcomes to see what happened after each signal.</p>
          <div className="flex flex-wrap items-center gap-2">
            {sel(memF, setMemF, [["all", "All setups"], ["ACTIVE", "Active"], ["CONFIRMED", "Confirmed"], ["WAITING", "Waiting (detected)"], ["INVALIDATED", "Invalidated"], ["EXITED", "Exited"], ["HIGH", "Historical high-score (85+)"]], "w-48")}
            <Button size="sm" onClick={() => void updateOutcomes()} disabled={tracking || !mem.length}>{tracking ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}Update outcomes</Button>
            <Button size="sm" variant="outline" onClick={() => { if (confirm("Delete all saved setups?")) saveMem([]); }}>Clear memory</Button>
            <div className="ml-auto"><ExportButtons targetRef={memRef} rows={() => memShown.map(m => ({ ...rowOf(m.r), Lifecycle: m.life, Detected: new Date(m.detectedAt).toLocaleString("en-IN"), Strategy: strategyOf(m.r), "1D %": m.outcome?.r1 ?? "", "3D %": m.outcome?.r3 ?? "", "5D %": m.outcome?.r5 ?? "", "10D %": m.outcome?.r10 ?? "", "20D %": m.outcome?.r20 ?? "", "1M %": m.outcome?.r1m ?? "", "3M %": m.outcome?.r3m ?? "", "MFE %": m.outcome?.mfe ?? "", "MAE %": m.outcome?.mae ?? "", "High after": m.outcome?.high ?? "", "Low after": m.outcome?.low ?? "", "Days to MFE": m.outcome?.daysToMfe ?? "", "Invalidated?": m.outcome ? (m.outcome.invalidated ? "Yes" : "No") : "" }))} filename="setup-memory" sheet="Setup Memory" /></div>
          </div>
          {record.length > 0 && (
            <div className="overflow-x-auto rounded border">
              <p className="px-2 pt-2 text-xs font-semibold">SETUP TRACK RECORD (by strategy, after 10 sessions)</p>
              <table className="w-full text-xs"><thead className="text-left text-muted-foreground"><tr>{["Strategy", "Setups", "Win % (10D)", "Avg 10D %", "Avg MFE %", "Avg MAE %", "Invalidated %"].map(h => <th key={h} className="px-2 py-1">{h}</th>)}</tr></thead>
                <tbody>{record.map(x => <tr key={x.k} className="border-t"><td className="px-2 py-1">{x.k}</td><td className="px-2">{x.n}</td><td className="px-2">{x.win}%</td><td className={`px-2 ${pctCls(x.avg10)}`}>{x.avg10}</td><td className="px-2 text-bull">{x.mfe}</td><td className="px-2 text-bear">{x.mae}</td><td className="px-2">{x.inv}%</td></tr>)}</tbody></table>
            </div>
          )}
          <div ref={memRef} className="overflow-x-auto rounded border">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 text-left text-muted-foreground"><tr>{["Symbol", "Detected", "Score", "Context", "Lifecycle", "Price then", "1D", "3D", "5D", "10D", "20D", "1M", "3M", "MFE", "MAE", "Inval?", ""].map(h => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{memShown.map(m => (
                <tr key={m.id} className="border-t">
                  <td className={`cursor-pointer px-2 py-1.5 font-semibold ${dirCls(m.r.direction)}`} onClick={() => setOpen(m.r)}>{m.r.symbol}</td>
                  <td className="px-2">{new Date(m.r.asOf).toLocaleDateString("en-IN")}</td>
                  <td className="px-2 font-mono">{m.r.score}</td>
                  <td className="px-2 text-[11px]">{m.r.context}</td>
                  <td className="px-2"><Select value={m.life} onValueChange={v => saveMem(mem.map(x => x.id === m.id ? { ...x, life: v as Life } : x))}><SelectTrigger className="h-7 w-36 text-[11px]"><SelectValue /></SelectTrigger><SelectContent>{LIFE.map(l => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent></Select></td>
                  <td className="px-2 font-mono">{fmt(m.r.ltp ?? m.r.price)}</td>
                  {(["r1", "r3", "r5", "r10", "r20", "r1m", "r3m"] as const).map(k => <td key={k} className={`px-2 font-mono ${pctCls(m.outcome?.[k])}`}>{m.outcome?.[k] ?? "—"}</td>)}
                  <td className="px-2 font-mono text-bull">{m.outcome?.mfe ?? "—"}</td>
                  <td className="px-2 font-mono text-bear">{m.outcome?.mae ?? "—"}</td>
                  <td className="px-2">{m.outcome ? (m.outcome.invalidated ? "Yes" : "No") : "—"}</td>
                  <td className="px-2"><Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => saveMem(mem.filter(x => x.id !== m.id))}><Trash2 className="h-3.5 w-3.5" /></Button></td>
                </tr>
              ))}</tbody>
            </table>
            {!memShown.length && <p className="py-6 text-center text-xs text-muted-foreground">No saved setups yet — scans save every 80+ setup automatically.</p>}
          </div>
          <section aria-label="MFE and MAE explained" className="rounded-lg border border-border bg-panel p-4 print:hidden">
            <h3 className="text-sm font-semibold text-gold">What MFE and MAE mean in this memory</h3>
            <div className="mt-3 grid min-w-0 gap-x-6 gap-y-4 md:grid-cols-2">
              <div>
                <h4 className="mb-1.5 text-sm font-semibold text-foreground">MFE — Maximum Favorable Excursion</h4>
                <ul className="space-y-2">
                  {[
                    "The largest percentage gain the stock moved in your setup's direction after the signal was detected, before any pullback.",
                    "Bullish setup: highest price after detection vs price then. Bearish setup: lowest price after detection vs price then.",
                    "Also shown: the MFE price itself and how many days it took to reach — tells you how quickly the trade worked at its best.",
                    "Green in the table: higher MFE means the setup captured a strong run in your favour at its best point.",
                  ].map(t => (
                    <li key={t} className="flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
                      <SquareCheck aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-gold" />
                      <span className="min-w-0 break-words">{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="mb-1.5 text-sm font-semibold text-foreground">MAE — Maximum Adverse Excursion</h4>
                <ul className="space-y-2">
                  {[
                    "The deepest percentage move against your setup's direction after the signal was detected — the worst drawdown you would have faced.",
                    "Bullish setup: lowest price after detection vs price then. Bearish setup: highest price after detection vs price then.",
                    "Red in the table: compare MAE with your stop distance. Stops tighter than the typical MAE get shaken out; stops beyond ~3% survive routine noise.",
                    "Reading both together: large MFE with small MAE means a clean move; small MFE with large MAE means the setup rarely worked.",
                  ].map(t => (
                    <li key={t} className="flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
                      <SquareCheck aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-gold" />
                      <span className="min-w-0 break-words">{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <p className="mt-3 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
              These values appear only after you press "Update outcomes", which reads subsequent prices for each saved setup. MFE/MAE describe stored setups on this device, not a verified backtest, and past behaviour does not guarantee future results.
            </p>
          </section>
        </div>
      )}

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          {open && (() => { const card = cardPlan(open); return (<>
            <DialogHeader><DialogTitle>{open.symbol} · {open.fno ? "F&O" : "Non-F&O"} · {open.context} · {open.action}</DialogTitle></DialogHeader>
            {prev.length > 0 && (
              <div className="rounded border border-gold/30 p-2 text-xs">
                <b className="text-gold">PREVIOUS SETUP DETECTED</b> — {prev.slice(0, 3).map(p => `${new Date(p.r.asOf).toLocaleDateString("en-IN")} (score ${p.r.score}, ${p.life}${p.outcome ? `, now ${p.outcome.now}%` : ""})`).join(" · ")}.
                {" "}{open.entry.volRatio < prev[0]!.r.entry.volRatio ? "Current setup remains aligned, but volume confirmation is weaker than the previous signal." : "Current volume confirmation is equal or stronger than the previous signal."}
              </div>
            )}
            <TradePoster d={{
              module: "Positional Trade Intelligence", symbol: open.symbol, subtitle: `TIDE → WAVE → ENTRY → EMA · ${open.fno ? "F&O" : "Non-F&O"}`,
              direction: open.direction === "BULL" ? "bull" : "bear", badge: open.action, score: open.score, grade: open.grade,
               entry: card.entry, entryType: `Entry zone ${fmt(open.plan.entryLo)} – ${fmt(open.plan.entryHi)}`, entryNote: open.plan.confirmation,
               stop: open.plan.invalidation, t1: +card.t1.toFixed(2), t2: +card.t2.toFixed(2), risk: +card.risk.toFixed(2), rr1: +card.rr1.toFixed(2), rr2: 2,
              current: open.ltp ?? open.price,
              stats: [["TIDE", open.tide.state.replace("TIDE ", "")], ["WAVE", `${open.wave.state} (K ${open.wave.k})`], ["Daily RSI", `${open.wave.rsi} · ${open.wave.rsiState}`], ["Entry", `${open.entry.tf} ${open.entry.type}`], ["EMA 4H", open.emaS.state], ["Volume", `${open.entry.volRatio}×`]],
              invalidates: `Close ${open.direction === "BULL" ? "below" : "above"} ${fmt(open.plan.invalidation)} (structural invalidation)`,
              candleAt: open.asOf, filename: `pti-${open.symbol}`,
              confirmationCharts: <><PtiPosterEvidence result={open} entry={card.entry} t1={card.t1} t2={card.t2} /><div><p className="mb-1 text-xs font-semibold">Weekly MACD (TIDE) — last completed weeks · gold MACD / grey signal</p><MacdMini s={open.tide.series} /></div></>,
              analysisDetails: {
                summary: `${open.context} — ${open.action}. Setup confidence score ${open.score}/100 (${open.grade}). Technical analysis only — no guaranteed returns.`,
                snapshots: [
                  { label: "TIDE · Weekly MACD 12,26,9", lines: [open.tide.state, `MACD ${open.tide.macd} / Signal ${open.tide.signal}`, `Histogram ${open.tide.histPrev} → ${open.tide.hist}`, open.tide.note] },
                  { label: "WAVE · Daily Stoch 14,3,3 + RSI 14", lines: [open.wave.state, `%K ${open.wave.k} / %D ${open.wave.d}`, `Transition: ${open.wave.transition}`, `RSI ${open.wave.rsi} · ${open.wave.rsiState}`, `Combined: ${open.wave.combo}`] },
                  { label: `ENTRY · ${open.entry.tf}`, lines: [open.entry.type, `Support ${zone(open.entry.support)}`, `Resistance ${zone(open.entry.resistance)}`, `Candle: ${open.entry.candle}`, `Volume ${open.entry.volRatio}×${open.entry.highVol ? " — HIGH VOLUME CONFIRMATION" : ""}`] },
                  { label: "EMA 5/13/26 · 4H", lines: [open.emaS.state, `${open.emaS.e5} / ${open.emaS.e13} / ${open.emaS.e26}`, `Spread ${open.emaS.spreadPct}%${open.emaS.squeeze ? " (squeeze)" : ""}`, `Stack: ${open.emaS.stack}`] },
                ],
                metrics: [["Divergence", `${open.divergence.type}${open.divergence.type !== "None" ? ` (${open.divergence.indicator}) · ${open.divergence.status}` : ""}`], ["Chart pattern", open.pattern ? `${open.pattern.name} (${open.pattern.confidence})` : "None"], ["Entry zone", `${fmt(open.plan.entryLo)} – ${fmt(open.plan.entryHi)}`], ["Support", zone(open.entry.support)], ["Resistance", zone(open.entry.resistance)], ["Invalidation", fmt(open.plan.invalidation)], ["R:R reference", `${open.plan.rr}`]],
                sections: [
                  { title: "Why — stage by stage", items: open.reasons, tone: open.direction === "BULL" ? "bull" : "bear" },
                  ...(open.conflict ? [{ title: "Conflict", items: [open.conflict], tone: "warn" as const }] : []),
                  ...(open.divergence.type !== "None" ? [{ title: "Divergence swing points", items: [open.divergence.points] }] : []),
                ],
                breakdown: open.breakdown.map(b => ({ label: b.label, points: `${b.pts}/${b.max}`, note: b.note })),
                note: "Setup confidence score — not a probability. Completed candles only.",
              },
            }} />
            <Button size="sm" variant="outline" onClick={() => void downloadXlsx([rowOf(open)], `pti-${open.symbol}-${stamp()}`, open.symbol)}>Download this result (Excel)</Button>
          </>); })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
