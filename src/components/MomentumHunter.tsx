import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Plug, RefreshCw, ArrowUpDown } from "lucide-react";
import { toast } from "sonner";
import { fyersStatus } from "@/lib/obo.functions";
import { HP_INDICES, HP_FNO, HP_OTHER } from "@/lib/hp.functions";
import { scanMomentum, type MhSignal } from "@/lib/momentum.functions";
import { MH_DEFAULTS, type MhSettings } from "@/lib/momentum-scan";
import { ExportButtons } from "@/components/ExportButtons";
import { downloadJpeg, stamp } from "@/lib/exporters";
import { Download } from "lucide-react";

type Plan = { entry: number; type: string; note: string; stop: number; risk: number; rr1: number; rr2: number } | null;
/** Suggests the next entry from the signal's own trigger, price and ATR — no extra data. */
function suggestEntry(s: MhSignal): Plan {
  if (s.stage === "INVALIDATED") return null;
  const bull = s.direction === "bull", sg = bull ? 1 : -1;
  const atr = Math.max(s.price * (s.atrPct || 1) / 100, s.price * 0.002);
  const dist = (s.price - s.trigger) * sg;
  let entry: number, type: string, note: string;
  if (s.stage === "WATCH" || s.stage === "APPROACHING") {
    entry = s.trigger + sg * 0.1 * atr; type = bull ? "Buy-stop above" : "Sell-stop below";
    note = `Enter only if a ${s.timeframe} candle closes ${bull ? "above" : "below"} ${fmt(s.trigger)}.`;
  } else if ((s.stage === "CONFIRMED" || s.stage === "RETEST") && dist <= 0.5 * atr) {
    entry = s.price; type = bull ? "Buy near" : "Sell near";
    note = `Price is still close to the breakout level; zone ${fmt(s.trigger)} – ${fmt(s.price)}.`;
  } else {
    entry = bull ? Math.max(s.trigger + 0.25 * atr, s.price - atr) : Math.min(s.trigger - 0.25 * atr, s.price + atr);
    type = bull ? "Buy limit on pullback" : "Sell limit on bounce";
    note = "Price has moved away from the trigger — wait for a pullback instead of chasing.";
  }
  const risk = Math.abs(entry - s.invalidation) || atr;
  const r = (t: number) => +(Math.abs(t - entry) / risk).toFixed(2);
  return { entry: +entry.toFixed(2), type, note, stop: s.invalidation, risk: +risk.toFixed(2), rr1: r(s.t1), rr2: r(s.t2) };
}

function TradePoster({ s }: { s: MhSignal }) {
  const ref = useRef<HTMLDivElement>(null);
  const p = suggestEntry(s);
  const bull = s.direction === "bull";
  const cell = (l: string, v: string, c = "") => (
    <div className="rounded-md border border-border bg-background/40 p-2"><div className="text-[9px] uppercase tracking-wide text-muted-foreground">{l}</div><div className={`font-mono text-sm font-bold ${c}`}>{v}</div></div>
  );
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex items-center justify-between">
        <div className="text-[11px] uppercase text-gold">Trade plan poster</div>
        <Button size="sm" variant="outline" onClick={() => downloadJpeg(ref.current, `${s.symbol}-plan-${stamp()}`).then(() => toast.success("Poster downloaded")).catch(e => toast.error(String(e)))}>
          <Download className="mr-1.5 h-4 w-4" />Download poster
        </Button>
      </div>
      <div ref={ref} className="space-y-3 rounded-xl border-2 border-gold bg-panel p-5">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-gold">TradeStrike AI · Momentum Hunter</div>
            <div className="text-3xl font-black">{s.symbol}</div>
            <div className="text-xs text-muted-foreground">{s.setup} · {s.timeframe}</div>
          </div>
          <div className="text-right">
            <div className={`text-lg font-black ${bull ? "text-bull" : "text-bear"}`}>{bull ? "BULLISH" : "BEARISH"}</div>
            <div className="text-xs">{s.stage} · {s.score}/100 · {s.grade}</div>
          </div>
        </div>
        {p ? (
          <div className={`rounded-lg border p-3 ${bull ? "border-bull" : "border-bear"}`}>
            <div className="text-[10px] uppercase text-muted-foreground">Suggested next entry — {p.type}</div>
            <div className={`font-mono text-3xl font-black ${bull ? "text-bull" : "text-bear"}`}>₹{fmt(p.entry)}</div>
            <div className="text-xs text-muted-foreground">{p.note}</div>
          </div>
        ) : <div className="rounded-lg border border-bear p-3 text-sm text-bear">Setup invalidated — no entry.</div>}
        <div className="grid grid-cols-3 gap-2">
          {cell("Current", fmt(s.price))}{cell("Trigger", fmt(s.trigger))}{cell("Stop loss", fmt(p?.stop ?? s.invalidation), "text-bear")}
          {cell("Target 1", fmt(s.t1), "text-bull")}{cell("Target 2", fmt(s.t2), "text-bull")}{cell("Target 3", fmt(s.t3), "text-bull")}
          {cell("Risk / share", fmt(p?.risk))}{cell("R:R to T1", p ? `1:${p.rr1}` : "—")}{cell("R:R to T2", p ? `1:${p.rr2}` : "—")}
        </div>
        <div className="grid grid-cols-4 gap-2 text-center text-[10px]">
          <div>RSI <b className="font-mono">{s.rsi}</b></div><div>Vol × <b className="font-mono">{s.volRatio}</b></div><div>ATR % <b className="font-mono">{s.atrPct}</b></div><div>RS <b className="font-mono">{s.rs ?? "—"}</b></div>
        </div>
        <div className="text-[11px]"><span className="text-bear">Invalidates: </span>{s.invalidates}</div>
        <div className="flex justify-between border-t border-border pt-2 text-[9px] text-muted-foreground">
          <span>Candle {new Date(s.candleAt).toLocaleString("en-IN")}</span><span>Research only — not investment advice</span>
        </div>
      </div>
    </div>
  );
}

type Uni = "index" | "fno" | "other";
type Cat = "top" | "radar" | "breakouts" | "breakdowns" | "retests" | "continuation" | "wait" | "invalid";
const BATCH = 6;
const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const CATS: [Cat, string, (s: MhSignal) => boolean][] = [
  ["top", "Top Momentum", s => s.score >= 75 && ["CONFIRMED", "RETEST", "CONTINUATION"].includes(s.stage)],
  ["radar", "Next Move Radar", s => s.stage === "WATCH" || s.stage === "APPROACHING"],
  ["breakouts", "Breakouts", s => s.stage === "CONFIRMED" && s.direction === "bull"],
  ["breakdowns", "Breakdowns", s => s.stage === "CONFIRMED" && s.direction === "bear"],
  ["retests", "Retests", s => s.stage === "RETEST"],
  ["continuation", "Continuation", s => s.stage === "CONTINUATION"],
  ["wait", "Wait (extended)", s => s.stage === "EXTENDED"],
  ["invalid", "Invalidated", s => s.stage === "INVALIDATED"],
];
const stageTone: Record<MhSignal["stage"], string> = {
  WATCH: "border-border text-muted-foreground", APPROACHING: "border-warn text-warn", CONFIRMED: "border-bull text-bull",
  RETEST: "border-gold text-gold", CONTINUATION: "border-bull/60 text-bull", EXTENDED: "border-warn/60 text-warn", INVALIDATED: "border-bear text-bear",
};
const PRESETS: { name: string; style: "intraday" | "positional"; dir: "both" | "bull" | "bear"; cat: Cat }[] = [
  { name: "Intraday breakouts", style: "intraday", dir: "bull", cat: "breakouts" },
  { name: "Intraday breakdowns", style: "intraday", dir: "bear", cat: "breakdowns" },
  { name: "Tomorrow watchlist", style: "positional", dir: "both", cat: "radar" },
  { name: "Positional breakouts", style: "positional", dir: "bull", cat: "breakouts" },
  { name: "Retest entries", style: "positional", dir: "both", cat: "retests" },
  { name: "Top momentum", style: "positional", dir: "both", cat: "top" },
];
type SortKey = "score" | "changePct" | "rsi" | "volRatio" | "atrPct" | "rs" | "rr" | "symbol" | "price";

export function MomentumHunter() {
  const status = useServerFn(fyersStatus);
  const scan = useServerFn(scanMomentum);
  const [connected, setConnected] = useState(false);
  const [unis, setUnis] = useState<Record<Uni, boolean>>({ index: true, fno: true, other: false });
  const [style, setStyle] = useState<"intraday" | "positional">("positional");
  const [dir, setDir] = useState<"both" | "bull" | "bear">("both");
  const [cat, setCat] = useState<Cat>("top");
  const [minScore, setMinScore] = useState(50);
  const [q, setQ] = useState("");
  const [cfg, setCfg] = useState<MhSettings>(MH_DEFAULTS);
  const [showCfg, setShowCfg] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState({ done: 0, total: 0 });
  const [sigs, setSigs] = useState<MhSignal[]>([]);
  const [missing, setMissing] = useState<{ symbol: string; reason: string }[]>([]);
  const [regime, setRegime] = useState<{ label: string; nifty: number; changePct: number } | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [sort, setSort] = useState<{ k: SortKey; desc: boolean }>({ k: "score", desc: true });
  const [open, setOpen] = useState<MhSignal | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => { status().then(r => setConnected(r.connected)).catch(() => {}); }, [status]);

  async function run() {
    const items: { symbol: string; universe: Uni }[] = [
      ...(unis.index ? HP_INDICES.map(i => ({ symbol: i.label, universe: "index" as const })) : []),
      ...(unis.fno ? HP_FNO.map(s => ({ symbol: s, universe: "fno" as const })) : []),
      ...(unis.other ? HP_OTHER.slice(0, 250).map(s => ({ symbol: s, universe: "other" as const })) : []),
    ];
    if (!items.length) { toast.error("Pick at least one universe"); return; }
    setBusy(true); setSigs([]); setMissing([]); setProg({ done: 0, total: items.length });
    try {
      for (let i = 0; i < items.length; i += BATCH) {
        const r = await scan({ data: { items: items.slice(i, i + BATCH), style, cfg } });
        setSigs(p => [...p, ...r.signals]); setMissing(p => [...p, ...r.missing]);
        if (r.regime) setRegime(r.regime); setAt(r.at);
        setProg({ done: Math.min(items.length, i + BATCH), total: items.length });
      }
      toast.success("Momentum scan complete");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { setBusy(false); }
  }

  const base = useMemo(() => sigs.filter(s => (dir === "both" || s.direction === dir) && (!q || s.symbol.includes(q.toUpperCase()))), [sigs, dir, q]);
  const catFn = CATS.find(c => c[0] === cat)![2];
  const rows = useMemo(() => {
    const r = base.filter(catFn).filter(s => cat === "invalid" || cat === "wait" || s.score >= minScore);
    const v = (s: MhSignal) => (s[sort.k] ?? -1e9) as number | string;
    return r.sort((a, b) => { const x = v(a), y = v(b); const c = x < y ? -1 : x > y ? 1 : 0; return sort.desc ? -c : c; });
  }, [base, catFn, cat, minScore, sort]);
  const th = (k: SortKey, l: string) => (
    <th className="cursor-pointer whitespace-nowrap px-2 py-1.5 text-left" onClick={() => setSort(s => ({ k, desc: s.k === k ? !s.desc : true }))}>
      {l}<ArrowUpDown className="ml-0.5 inline h-3 w-3 opacity-50" />
    </th>
  );
  const exportRows = () => rows.map(s => ({
    Symbol: s.symbol, Price: s.price, "Change %": s.changePct, Direction: s.direction, Stage: s.stage, Setup: s.setup, Score: s.score, Grade: s.grade,
    Timeframe: s.timeframe, RSI: s.rsi, "Vol ratio": s.volRatio, "ATR %": s.atrPct, EMA: s.emaStructure, RS: s.rs ?? "", Trigger: s.trigger,
    Invalidation: s.invalidation, T1: s.t1, T2: s.t2, T3: s.t3, RR: s.rr, Candle: new Date(s.candleAt).toLocaleString("en-IN"),
  }));
  const age = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
  const num = (k: keyof MhSettings, l: string, step = 1) => (
    <label className="flex items-center gap-1.5 rounded-md border border-border px-2 text-xs">{l}
      <Input type="number" step={step} value={cfg[k]} onChange={e => setCfg(c => ({ ...c, [k]: Number(e.target.value) || MH_DEFAULTS[k] }))} className="h-8 w-16 border-0 p-0 font-mono" />
    </label>
  );

  return (
    <div className="space-y-4">
      <Card className="bg-panel border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm uppercase tracking-wide text-gold">TradeStrike AI — Momentum Hunter</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Finds stocks preparing for, confirming, retesting or continuing breakouts/breakdowns on real Fyers candles. Research scanner — not a return guarantee.</p>
            </div>
            {connected ? <Badge className="bg-bull text-primary-foreground">Fyers connected</Badge> : (
              <Button asChild variant="outline" size="sm"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />Connect Fyers</a></Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map(p => (
              <Button key={p.name} size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => { setStyle(p.style); setDir(p.dir); setCat(p.cat); }}>{p.name}</Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {([["index", `Indices (${HP_INDICES.length})`], ["fno", `F&O stocks (${HP_FNO.length})`], ["other", "Cash (non-F&O, 250)"]] as [Uni, string][]).map(([k, l]) => (
              <Button key={k} size="sm" variant={unis[k] ? "default" : "outline"} className={unis[k] ? "bg-gold text-primary-foreground hover:bg-gold/90" : ""} onClick={() => setUnis(p => ({ ...p, [k]: !p[k] }))}>{l}</Button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <Select value={style} onValueChange={v => setStyle(v as typeof style)}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="intraday">Intraday (15M, 1H context)</SelectItem><SelectItem value="positional">Positional (Daily, Weekly context)</SelectItem></SelectContent>
            </Select>
            <Select value={dir} onValueChange={v => setDir(v as typeof dir)}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="both">Bullish + Bearish</SelectItem><SelectItem value="bull">Bullish only</SelectItem><SelectItem value="bear">Bearish only</SelectItem></SelectContent>
            </Select>
            <label className="flex items-center gap-2 rounded-md border border-border px-2 text-xs">Min score<Input type="number" value={minScore} onChange={e => setMinScore(Number(e.target.value) || 0)} className="h-8 border-0 p-0 font-mono" /></label>
            <Input placeholder="Search symbol" value={q} onChange={e => setQ(e.target.value)} className="h-10" />
            <Button onClick={run} disabled={busy || !connected} className="h-10 bg-gold text-primary-foreground hover:bg-gold/90">
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}{busy ? `Scanning ${prog.done}/${prog.total}` : "Scan / Refresh"}
            </Button>
          </div>
          <button className="text-[11px] text-gold underline" onClick={() => setShowCfg(v => !v)}>{showCfg ? "Hide" : "Show"} breakout settings</button>
          {showCfg && (
            <div className="flex flex-wrap gap-2">
              {num("volMult", "Vol ×", 0.1)}{num("bufferPct", "Buffer %", 0.05)}{num("rsiBull", "RSI bull ≥")}{num("rsiBear", "RSI bear ≤")}{num("minBodyPct", "Body % ≥")}{num("lookback", "Lookback")}
              <Button size="sm" variant="ghost" onClick={() => setCfg(MH_DEFAULTS)}>Reset</Button>
              <p className="w-full text-[11px] text-muted-foreground">Settings apply on the next scan.</p>
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">Only completed candles are used. Full F&amp;O scans take several minutes because of Fyers rate limits; results appear batch by batch.</p>
        </CardContent>
      </Card>

      {(regime || sigs.length > 0) && (
        <Card className="bg-panel border-border">
          <CardContent className="flex flex-wrap items-center gap-3 py-3 text-xs">
            {regime && <>
              <span className="text-muted-foreground">Market regime</span>
              <Badge variant="outline" className={regime.label === "Bullish" ? "border-bull text-bull" : regime.label === "Bearish" ? "border-bear text-bear" : "border-warn text-warn"}>{regime.label}</Badge>
              <span className="font-mono">NIFTY {fmt(regime.nifty)} ({regime.changePct > 0 ? "+" : ""}{regime.changePct}%)</span>
            </>}
            <span className="text-muted-foreground">Bull {base.filter(s => s.direction === "bull").length} · Bear {base.filter(s => s.direction === "bear").length}</span>
            {at && <span className="text-muted-foreground">Updated {new Date(at).toLocaleTimeString("en-IN")}</span>}
            {missing.length > 0 && <span className="text-warn">{missing.length} symbols had no data</span>}
          </CardContent>
        </Card>
      )}

      <Card className="bg-panel border-border">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {CATS.map(([k, l, fn]) => (
                <Button key={k} size="sm" variant={cat === k ? "default" : "outline"} className={`h-7 text-[11px] ${cat === k ? "bg-gold text-primary-foreground hover:bg-gold/90" : ""}`} onClick={() => setCat(k)}>
                  {l} <span className="ml-1 font-mono opacity-70">{base.filter(fn).length}</span>
                </Button>
              ))}
            </div>
            <ExportButtons filename={`momentum-${cat}`} rows={exportRows} targetRef={tableRef} />
          </div>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">{busy ? "Scanning…" : sigs.length ? "No setups in this category at the current filters." : connected ? "Run a scan to see momentum setups." : "Connect Fyers to scan real market data."}</p>
          ) : (
            <div ref={tableRef} className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-[10px] uppercase text-muted-foreground">
                  <tr>{th("symbol", "Symbol")}{th("price", "Price")}{th("changePct", "Chg %")}<th className="px-2 text-left">Dir</th><th className="px-2 text-left">Stage</th>{th("score", "Score")}{th("rsi", "RSI")}{th("volRatio", "Vol ×")}{th("atrPct", "ATR %")}<th className="px-2 text-left">EMA</th>{th("rs", "RS")}<th className="px-2 text-left">Trigger</th><th className="px-2 text-left">Invalid.</th>{th("rr", "R:R")}<th className="px-2 text-left">Age</th></tr>
                </thead>
                <tbody className="font-mono">
                  {rows.map((s, i) => (
                    <tr key={`${s.symbol}-${s.direction}-${i}`} className="cursor-pointer border-t border-border hover:bg-muted/30" onClick={() => setOpen(s)}>
                      <td className="px-2 py-1.5 font-semibold">{s.symbol}</td>
                      <td className="px-2">{fmt(s.price)}</td>
                      <td className={`px-2 ${s.changePct >= 0 ? "text-bull" : "text-bear"}`}>{s.changePct}</td>
                      <td className={`px-2 ${s.direction === "bull" ? "text-bull" : "text-bear"}`}>{s.direction === "bull" ? "BULL" : "BEAR"}</td>
                      <td className="px-2"><Badge variant="outline" className={`text-[9px] ${stageTone[s.stage]}`}>{s.stage}</Badge></td>
                      <td className="px-2 font-semibold">{s.score}</td>
                      <td className="px-2">{s.rsi}</td>
                      <td className="px-2">{s.volRatio}</td>
                      <td className="px-2">{s.atrPct}</td>
                      <td className="whitespace-nowrap px-2 font-sans text-[10px]">{s.emaStructure}</td>
                      <td className="px-2">{s.rs ?? "—"}</td>
                      <td className="px-2">{fmt(s.trigger)}</td>
                      <td className="px-2 text-bear">{fmt(s.invalidation)}</td>
                      <td className="px-2">1:{s.rr}</td>
                      <td className="px-2 text-muted-foreground">{age(s.candleAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {missing.length > 0 && (
            <details className="mt-3 text-[11px] text-muted-foreground"><summary className="cursor-pointer">Data errors ({missing.length})</summary>
              <ul className="mt-1 space-y-0.5">{missing.slice(0, 60).map((m, i) => <li key={i}>{m.symbol}: {m.reason}</li>)}</ul>
            </details>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          {open && <>
            <DialogHeader><DialogTitle className="flex flex-wrap items-center gap-2">{open.symbol}
              <Badge variant="outline" className={stageTone[open.stage]}>{open.stage}</Badge>
              <Badge variant="outline">{open.score}/100 · {open.grade}</Badge>
            </DialogTitle></DialogHeader>
            <p className="text-sm font-semibold">{open.setup}</p>
            <p className="text-xs text-muted-foreground">{open.timeframe} · candle {new Date(open.candleAt).toLocaleString("en-IN")}</p>
            <div className="grid grid-cols-3 gap-2 text-xs sm:grid-cols-6">
              {([["Trigger", open.trigger], ["Invalidation", open.invalidation], ["T1", open.t1], ["T2", open.t2], ["T3", open.t3], ["R:R", `1:${open.rr}`]] as [string, number | string][]).map(([l, v]) => (
                <div key={l} className="rounded-md border border-border p-2"><div className="text-[10px] uppercase text-muted-foreground">{l}</div><div className="font-mono font-semibold">{typeof v === "number" ? fmt(v) : v}</div></div>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">Targets: {open.targetMethod}</p>
            {([["Why this appeared", open.why, ""], ["What confirms it", open.confirms, "text-bull"], ["What is missing", open.missing, "text-warn"]] as [string, string[], string][]).map(([t, l, c]) => l.length > 0 && (
              <div key={t}><div className="text-[11px] uppercase text-gold">{t}</div><ul className={`text-xs ${c}`}>{l.map((x, i) => <li key={i}>• {x}</li>)}</ul></div>
            ))}
            <div><div className="text-[11px] uppercase text-gold">What invalidates it</div><p className="text-xs text-bear">{open.invalidates}</p></div>
            <div>
              <div className="text-[11px] uppercase text-gold">Score breakdown</div>
              <table className="w-full text-xs"><tbody>{open.breakdown.map(b => (
                <tr key={b.k} className="border-t border-border"><td className="py-1">{b.k}</td><td className="font-mono">{b.pts}/{b.max}</td><td className="text-muted-foreground">{b.note}</td></tr>
              ))}</tbody></table>
            </div>
            <p className="text-[11px] text-muted-foreground">Scores describe technical setup quality, not probability of profit.</p>
            <TradePoster s={open} />
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
