import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Plug, RefreshCw, Check, X } from "lucide-react";
import { toast } from "sonner";
import { fyersStatus } from "@/lib/obo.functions";
import { HP_INDICES, HP_FNO, HP_OTHER } from "@/lib/hp.functions";
import { scanEma, type EmaSignal } from "@/lib/ema.functions";
import { ExportButtons } from "@/components/ExportButtons";
import { TradePoster } from "@/components/TradePoster";
import { downloadXlsx, stamp } from "@/lib/exporters";
import { EmaSqueeze } from "@/components/EmaSqueeze";

type Uni = "index" | "fno" | "other";
const BATCH = 12;
const fmt = (x: number) => x.toLocaleString("en-IN", { maximumFractionDigits: 2 });

const rowOf = (s: EmaSignal) => ({
  Symbol: s.symbol, Timeframe: s.timeframe, Direction: s.direction, Verdict: s.verdict, Score: s.score, Setup: s.setup,
  "Live price": s.ltp ?? "", "Signal close": s.entry, Price: s.price, Entry: s.entry, Stop: s.stop, "Target 1 (2R)": s.t1, "Target 2 (3R)": s.t2, RSI: s.rsi, "Volume x": s.volRatio,
  "HTF aligned": s.htfAligned ? "Yes" : "No", "EMA 5": s.e5, "EMA 13": s.e13, "EMA 26": s.e26, "EMA 20": s.e20, "EMA 50": s.e50, "EMA 200": s.e200,
  "Weekly/Daily confluence": s.mtf ? [s.mtf.htfTest, s.mtf.ltfTest, s.mtf.ltfMomentum ? "Daily 5/13/26" : ""].filter(Boolean).join(" · ") : "", Reasons: s.reasons.join("; "), "Candle time": new Date(s.asOf).toLocaleString("en-IN"),
});

export function EmaConfluence() {
  const status = useServerFn(fyersStatus);
  const scan = useServerFn(scanEma);
  const [connected, setConnected] = useState(false);
  const [unis, setUnis] = useState<Record<Uni, boolean>>({ index: true, fno: true, other: false });
  const [tf, setTf] = useState<"D" | "60" | "W">("D");
  const [dir, setDir] = useState<"both" | "LONG" | "SHORT">("both");
  const [minScore, setMinScore] = useState(55);
  const [q, setQ] = useState("");
  const [combo, setCombo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState({ done: 0, total: 0 });
  const [sigs, setSigs] = useState<EmaSignal[]>([]);
  const [missing, setMissing] = useState<{ symbol: string; reason: string }[]>([]);
  const [open, setOpen] = useState<EmaSignal | null>(null);
  const [sub, setSub] = useState<"confluence" | "squeeze">("confluence");
  const stop = useRef(false);
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => { status().then(r => setConnected(r.connected)).catch(() => {}); }, [status]);

  async function run() {
    const items = [
      ...(unis.index ? HP_INDICES.map(i => ({ symbol: i.label, universe: "index" as const })) : []),
      ...(unis.fno ? HP_FNO.map(s => ({ symbol: s, universe: "fno" as const })) : []),
      ...(unis.other ? HP_OTHER.map(s => ({ symbol: s, universe: "other" as const })) : []),
    ];
    if (!items.length) return toast.error("Pick at least one universe");
    stop.current = false; setBusy(true); setSigs([]); setMissing([]); setProg({ done: 0, total: items.length });
    try {
      for (let i = 0; i < items.length && !stop.current; i += BATCH) {
        const r = await scan({ data: { items: items.slice(i, i + BATCH), tf, minScore: 40 } });
        setSigs(p => [...p, ...r.signals]); setMissing(p => [...p, ...r.missing]);
        setProg({ done: Math.min(items.length, i + BATCH), total: items.length });
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { setBusy(false); }
  }

  const shown = useMemo(() => sigs
    .filter(s => s.score >= minScore && (dir === "both" || s.direction === dir) && (!q || s.symbol.includes(q.toUpperCase())) && (!combo || !!s.mtf))
    .sort((a, b) => b.score - a.score), [sigs, minScore, dir, q, combo]);

  const vColor = (v: string) => v === "STRONG" ? "bg-bull/15 text-bull border-bull/30" : v === "GOOD" ? "bg-gold/15 text-gold border-gold/30" : "bg-muted text-muted-foreground";

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle>EMA CONFLUENCE SETUP</CardTitle>
        <p className="text-xs text-muted-foreground">5/13/26 EMA Momentum + 20/50/200 EMA Structure + RSI/MACD Divergence · completed candles only · analysis only, no orders</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant={connected ? "outline" : "default"} size="sm">
            <a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Fyers connected — reconnect" : "Connect Fyers"}</a>
          </Button>
          <Badge variant="outline" className={connected ? "border-bull/30 bg-bull/15 text-bull" : "border-bear/30 bg-bear/15 text-bear"}>
            {connected ? "Fyers live" : "Fyers not connected"}
          </Badge>
          <Button size="sm" variant={sub === "confluence" ? "default" : "outline"} onClick={() => setSub("confluence")}>Confluence</Button>
          <Button size="sm" variant={sub === "squeeze" ? "default" : "outline"} onClick={() => setSub("squeeze")}>EMA Squeeze</Button>
        </div>
        {sub === "squeeze" ? <EmaSqueeze /> : (<>
        <div className="flex flex-wrap items-center gap-2">
          {([["index", `Indices (${HP_INDICES.length})`], ["fno", `F&O (${HP_FNO.length})`], ["other", `Non-F&O (${HP_OTHER.length})`]] as const).map(([k, l]) => (
            <Button key={k} size="sm" variant={unis[k] ? "default" : "outline"} onClick={() => setUnis(u => ({ ...u, [k]: !u[k] }))}>{l}</Button>
          ))}
          <Select value={tf} onValueChange={v => setTf(v as "D" | "60" | "W")}>
            <SelectTrigger className="h-8 w-44"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="W">Weekly (positional)</SelectItem><SelectItem value="D">Daily (swing)</SelectItem><SelectItem value="60">1-Hour (short term)</SelectItem></SelectContent>
          </Select>
          {busy
            ? <Button size="sm" variant="destructive" onClick={() => { stop.current = true; }}>Stop ({prog.done}/{prog.total})</Button>
            : <Button size="sm" onClick={() => void run()}><RefreshCw className="mr-1.5 h-4 w-4" />Scan</Button>}
          {busy && <Loader2 className="h-4 w-4 animate-spin text-gold" />}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={dir} onValueChange={v => setDir(v as typeof dir)}>
            <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="both">Long + Short</SelectItem><SelectItem value="LONG">Long only</SelectItem><SelectItem value="SHORT">Short only</SelectItem></SelectContent>
          </Select>
          <Select value={String(minScore)} onValueChange={v => setMinScore(Number(v))}>
            <SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
            <SelectContent>{[40, 55, 60, 75].map(n => <SelectItem key={n} value={String(n)}>Score ≥ {n}</SelectItem>)}</SelectContent>
          </Select>
          {tf === "W" && <Button size="sm" variant={combo ? "default" : "outline"} onClick={() => setCombo(c => !c)} title="Weekly 50/200 EMA testing or completed + Daily 20 EMA test or Daily 5/13/26 confluence">Weekly + Daily EMA confluence only</Button>}
          <Input className="h-8 w-40" placeholder="Search symbol" value={q} onChange={e => setQ(e.target.value)} />
          <span className="text-xs text-muted-foreground">{shown.length} setups</span>
          <div className="ml-auto"><ExportButtons targetRef={tableRef} rows={() => shown.map(rowOf)} filename="ema-confluence" sheet="EMA Confluence" /></div>
        </div>

        <div ref={tableRef} className="overflow-x-auto rounded border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>{["Symbol", "Side", "Verdict", "Score", "Setup", "Price", "Entry", "Stop", "T1", "T2", "RSI", ""].map(h => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map(s => (
                <tr key={s.symbol + s.direction} className="cursor-pointer border-t hover:bg-muted/30" onClick={() => setOpen(s)}>
                  <td className="px-2 py-1.5 font-semibold">{s.symbol}</td>
                  <td className={`px-2 font-semibold ${s.direction === "LONG" ? "text-bull" : "text-bear"}`}>{s.direction}</td>
                  <td className="px-2"><Badge variant="outline" className={vColor(s.verdict)}>{s.verdict}</Badge></td>
                  <td className="px-2 font-mono">{s.score}</td>
                  <td className="px-2">{s.setup}{s.mtf && <div className="text-[10px] text-gold">{[s.mtf.htfTest, s.mtf.ltfTest, s.mtf.ltfMomentum ? "Daily 5/13/26" : ""].filter(Boolean).join(" · ")}</div>}</td>
                  <td className="px-2 font-mono">{fmt(s.price)}{s.ltp != null && <span className={`ml-1 text-[10px] ${(s.ltpChg ?? 0) >= 0 ? "text-bull" : "text-bear"}`}>LIVE {(s.ltpChg ?? 0) >= 0 ? "+" : ""}{s.ltpChg}%</span>}</td>
                  <td className="px-2 font-mono">{fmt(s.entry)}</td>
                  <td className="px-2 font-mono text-bear">{fmt(s.stop)}</td>
                  <td className="px-2 font-mono text-bull">{fmt(s.t1)}</td>
                  <td className="px-2 font-mono text-bull">{fmt(s.t2)}</td>
                  <td className="px-2 font-mono">{s.rsi}</td>
                  <td className="px-2"><Button size="sm" variant="ghost" className="h-7" onClick={e => { e.stopPropagation(); void downloadXlsx([rowOf(s)], `ema-${s.symbol}-${stamp()}`, s.symbol); }}>Excel</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p className="py-6 text-center text-xs text-muted-foreground">{busy ? "Scanning…" : connected ? "Run a scan to see EMA setups." : "Connect Fyers to scan real market data."}</p>}
        </div>
        {missing.length > 0 && <p className="text-[11px] text-muted-foreground">{missing.length} symbols skipped (not enough data or fetch error).</p>}

        <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
          <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
            {open && (<>
              <DialogHeader><DialogTitle>{open.symbol} · {open.direction} · {open.setup}</DialogTitle></DialogHeader>
              <TradePoster d={{
                module: "EMA Confluence Setup", symbol: open.symbol, subtitle: `${open.timeframe} · ${open.setup}`,
                direction: open.direction === "LONG" ? "bull" : "bear", badge: open.verdict, score: open.score, grade: open.verdict,
                entry: open.entry, entryType: open.direction === "LONG" ? "Buy near" : "Sell near",
                entryNote: `Enter near the close of the last completed ${open.timeframe} candle; skip if price runs far from ${fmt(open.entry)}.`,
                stop: open.stop, t1: open.t1, t2: open.t2, risk: +Math.abs(open.entry - open.stop).toFixed(2), rr1: 2, rr2: 3,
                current: open.price, stats: [["RSI", String(open.rsi)], ["Volume", `${open.volRatio}×`], ["EMA 20/50/200", `${fmt(open.e20)} / ${fmt(open.e50)} / ${fmt(open.e200)}`], ["EMA 5/13/26", `${fmt(open.e5)} / ${fmt(open.e13)} / ${fmt(open.e26)}`], ["Higher TF", open.htfAligned ? "Aligned" : "Not aligned"]],
                invalidates: `A ${open.timeframe} close ${open.direction === "LONG" ? "below" : "above"} ${fmt(open.stop)}`,
                candleAt: open.asOf, filename: `ema-${open.symbol}`,
              }} />
              <div className="grid gap-1 sm:grid-cols-2">
                {open.checks.map(c => (
                  <div key={c.label} className="flex items-center gap-2 text-xs">
                    {c.ok ? <Check className="h-3.5 w-3.5 text-bull" /> : <X className="h-3.5 w-3.5 text-muted-foreground" />}
                    <span className={c.ok ? "" : "text-muted-foreground"}>{c.label}</span>
                  </div>
                ))}
              </div>
              <Button size="sm" variant="outline" onClick={() => void downloadXlsx([rowOf(open)], `ema-${open.symbol}-${stamp()}`, open.symbol)}>Download this result (Excel)</Button>
            </>)}
          </DialogContent>
        </Dialog>
        </>)}
      </CardContent>
    </Card>
  );
}
