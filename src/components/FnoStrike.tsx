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
import { scanFnoStrike, type IsSignal } from "@/lib/fnostrike.functions";
import { FNO_STOCKS } from "@/lib/fno-universe";
import { TradePoster } from "@/components/TradePoster";
import { downloadXlsx, stamp } from "@/lib/exporters";

const UNIVERSE = Array.from(new Set(FNO_STOCKS));
const BATCH = 10;
const fmt = (x: number | null | undefined) => x == null ? "—" : x.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const rowOf = (s: IsSignal) => ({
  Stock: s.index, Bias15M: s.bias, Regime: s.regime, Action: s.action, Side: s.action === "BUY CALL" ? "Bullish" : s.action === "BUY PUT" ? "Bearish" : "—",
  State: s.state, Grade: s.grade, Score: s.score, Setup: s.setup,
  "Live price": s.ltp ?? "", "Signal close (5M)": s.price, Entry: s.entry, Stop: s.stop, "T1 (1:1)": s.t1, "T2 (1:2)": s.t2, "T3 (1:3)": s.t3 ?? "",
  VWAP: s.vwap, "Opening range high": s.orh ?? "", "Opening range low": s.orl ?? "", "Prev day high": s.pdh ?? "", "Prev day low": s.pdl ?? "",
  "RSI 5M": s.rsi5, "RSI 15M": s.rsi15, Options: s.options.map(o => `${o.tag} ${o.strike}${o.type} ₹${o.ltp}${o.liquid ? "" : " (thin)"}`).join("; "),
  Reasons: s.notes.join("; "), Warnings: s.warnings.join("; "), "Candle time": new Date(s.asOf).toLocaleString("en-IN"),
});
const gradeCls = (g: string) => g === "A+" ? "border-bull/30 bg-bull/15 text-bull" : g === "A" ? "border-gold/30 bg-gold/15 text-gold" : g === "WATCH" ? "border-warn/30 text-warn" : "text-muted-foreground";
const tone = (s: IsSignal) => s.action === "BUY CALL" ? "text-bull" : s.action === "BUY PUT" ? "text-bear" : "text-muted-foreground";

export function FnoStrike() {
  const status = useServerFn(fyersStatus);
  const scan = useServerFn(scanFnoStrike);
  const [connected, setConnected] = useState(false);
  const [size, setSize] = useState(UNIVERSE.length);
  const [options, setOptions] = useState(true);
  const [side, setSide] = useState<"trade" | "all" | "BUY CALL" | "BUY PUT">("trade");
  const [minGrade, setMinGrade] = useState<"all" | "WATCH" | "A">("WATCH");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState({ done: 0, total: 0 });
  const [sigs, setSigs] = useState<IsSignal[]>([]);
  const [missing, setMissing] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const [open, setOpen] = useState<IsSignal | null>(null);
  const stop = useRef(false);

  useEffect(() => { status().then(r => setConnected(r.connected)).catch(() => {}); }, [status]);

  async function run() {
    const list = UNIVERSE.slice(0, size);
    stop.current = false; setBusy(true); setSigs([]); setMissing(0); setProg({ done: 0, total: list.length });
    try {
      for (let i = 0; i < list.length && !stop.current; i += BATCH) {
        const r = await scan({ data: { symbols: list.slice(i, i + BATCH), options } });
        if (r.error) { toast.error(r.error); break; }
        setSigs(p => [...p, ...r.signals]); setMissing(p => p + r.missing.length); setAt(r.at);
        setProg({ done: Math.min(list.length, i + BATCH), total: list.length });
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { setBusy(false); }
  }

  const rank = { "A+": 3, A: 2, WATCH: 1, "NO TRADE": 0 } as const;
  const shown = useMemo(() => sigs.filter(s =>
    (side === "all" || (side === "trade" ? s.action !== "NO TRADE" : s.action === side)) &&
    (minGrade === "all" || rank[s.grade] >= rank[minGrade]) && (!q || s.index.includes(q.toUpperCase())),
  ).sort((a, b) => b.score - a.score), [sigs, side, minGrade, q]);

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle>FNO STRIKE INTRADAY</CardTitle>
        <p className="text-xs font-semibold text-gold">{UNIVERSE.length} NSE F&O stocks · same engine as IndexStrike</p>
        <p className="text-xs text-muted-foreground">15-minute direction + 5-minute trigger · completed candles only · bullish (Buy Call) / bearish (Buy Put) with entry, stop and 1:1/1:2/1:3 exits · analysis only, no orders placed</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant={connected ? "outline" : "default"} size="sm">
            <a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Fyers connected — reconnect" : "Connect Fyers"}</a>
          </Button>
          <Badge variant="outline" className={connected ? "border-bull/30 bg-bull/15 text-bull" : "border-bear/30 bg-bear/15 text-bear"}>{connected ? "Fyers live" : "Fyers not connected"}</Badge>
          <Select value={String(size)} onValueChange={v => setSize(Number(v))}>
            <SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
            <SelectContent>{[50, 100, 150, UNIVERSE.length].map(n => <SelectItem key={n} value={String(n)}>{n === UNIVERSE.length ? `All ${n} F&O` : `First ${n}`}</SelectItem>)}</SelectContent>
          </Select>
          <Button size="sm" variant={options ? "default" : "outline"} onClick={() => setOptions(o => !o)}>Option contracts {options ? "ON" : "OFF"}</Button>
          {busy
            ? <Button size="sm" variant="destructive" onClick={() => { stop.current = true; }}>Stop ({prog.done}/{prog.total})</Button>
            : <Button size="sm" onClick={() => void run()}><RefreshCw className="mr-1.5 h-4 w-4" />Scan</Button>}
          {busy && <Loader2 className="h-4 w-4 animate-spin text-gold" />}
          {at && <span className="text-xs text-muted-foreground">Updated {new Date(at).toLocaleTimeString("en-IN")}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={side} onValueChange={v => setSide(v as typeof side)}>
            <SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="trade">Bullish + Bearish</SelectItem><SelectItem value="BUY CALL">Bullish (Buy Call)</SelectItem><SelectItem value="BUY PUT">Bearish (Buy Put)</SelectItem><SelectItem value="all">Include No Trade</SelectItem></SelectContent>
          </Select>
          <Select value={minGrade} onValueChange={v => setMinGrade(v as typeof minGrade)}>
            <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="A">A and A+</SelectItem><SelectItem value="WATCH">Watch and up</SelectItem><SelectItem value="all">All grades</SelectItem></SelectContent>
          </Select>
          <Input className="h-8 w-40" placeholder="Search stock" value={q} onChange={e => setQ(e.target.value)} />
          <span className="text-xs text-muted-foreground">{shown.length} results</span>
          {shown.length > 0 && <Button size="sm" variant="outline" className="ml-auto" onClick={() => void downloadXlsx(shown.map(rowOf), `fnostrike-${stamp()}`, "FNO Strike")}>Excel (all)</Button>}
        </div>

        <div className="overflow-x-auto rounded border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>{["Stock", "Action", "Grade", "State", "Setup", "Live", "Entry", "Stop", "T1", "T2", "T3", "Contract", ""].map(h => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map(s => (
                <tr key={s.index} className="cursor-pointer border-t hover:bg-muted/30" onClick={() => setOpen(s)}>
                  <td className="px-2 py-1.5 font-semibold">{s.index}</td>
                  <td className={`px-2 font-semibold ${tone(s)}`}>{s.action}</td>
                  <td className="px-2"><Badge variant="outline" className={gradeCls(s.grade)}>{s.grade} · {s.score}</Badge></td>
                  <td className="px-2">{s.state}</td>
                  <td className="px-2">{s.setup}</td>
                  <td className="px-2 font-mono">{fmt(s.ltp ?? s.price)}{s.ltpChg != null && <span className={`ml-1 text-[10px] ${s.ltpChg >= 0 ? "text-bull" : "text-bear"}`}>{s.ltpChg >= 0 ? "+" : ""}{s.ltpChg}%</span>}</td>
                  <td className="px-2 font-mono">{fmt(s.entry)}</td>
                  <td className="px-2 font-mono text-bear">{fmt(s.stop)}</td>
                  <td className="px-2 font-mono text-bull">{fmt(s.t1)}</td>
                  <td className="px-2 font-mono text-bull">{fmt(s.t2)}</td>
                  <td className="px-2 font-mono text-bull">{fmt(s.t3)}</td>
                  <td className="px-2 font-mono text-gold">{s.options[0] ? `${s.options[0].strike}${s.options[0].type} ₹${fmt(s.options[0].ltp)}` : "—"}</td>
                  <td className="px-2"><Button size="sm" variant="ghost" className="h-7" onClick={e => { e.stopPropagation(); void downloadXlsx([rowOf(s)], `fnostrike-${s.index}-${stamp()}`, s.index); }}>Excel</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p className="py-6 text-center text-xs text-muted-foreground">{busy ? "Scanning F&O stocks…" : connected ? "Press Scan to analyse F&O stocks." : "Connect Fyers to analyse live stock data."}</p>}
        </div>
        {missing > 0 && <p className="text-[11px] text-muted-foreground">{missing} stocks skipped (not enough candles or fetch error).</p>}
        <p className="text-[11px] text-muted-foreground">Full scan of all F&O stocks takes about 3–4 minutes. Option contracts are fetched only for A/A+ ideas. Scores are ranking thresholds, not win probabilities.</p>
      </CardContent>

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          {open && (<>
            <DialogHeader><DialogTitle>{open.index} — {open.action}</DialogTitle></DialogHeader>
            {open.action !== "NO TRADE" && (
              <TradePoster d={{
                module: "FNO Strike Intraday", symbol: open.index, subtitle: `${open.setup} · 15M ${open.bias} · 5M trigger`,
                direction: open.action === "BUY CALL" ? "bull" : "bear", badge: open.action, score: open.score, grade: open.grade,
                entry: open.entry, entryType: open.action === "BUY CALL" ? "Buy above" : "Sell below", entryNote: "Completed 5M candle close", stop: open.stop, t1: open.t1, t2: open.t2, t3: open.t3,
                risk: Math.abs(open.entry - open.stop), rr1: 1, rr2: 2, current: open.ltp ?? open.price,
                stats: [["VWAP", fmt(open.vwap)], ["RSI 5M", String(open.rsi5)], ["RSI 15M", String(open.rsi15)], ["State", open.state], ...(open.options[0] ? [["Contract", `${open.options[0].strike}${open.options[0].type} ₹${fmt(open.options[0].ltp)}`] as [string, string]] : [])],
                invalidates: `5M close ${open.action === "BUY CALL" ? "below" : "above"} ${fmt(open.stop)} or the 5M 50 EMA ${fmt(open.e.e50)}`,
                candleAt: open.asOf, filename: `fnostrike-${open.index}`,
                chart: { candles: open.chart, timeframe: "5M", points: [], nextWave: open.action, confidence: open.score },
              }} />
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase text-gold">Confluence score</h4>
                <ul className="space-y-1 text-xs">{open.checks.map(c => (
                  <li key={c.label} className="flex items-center gap-2">{c.ok ? <Check className="h-3.5 w-3.5 text-bull" /> : <X className="h-3.5 w-3.5 text-bear" />}<span className="flex-1">{c.label}</span><span className="font-mono text-muted-foreground">{c.ok ? c.pts : 0}/{c.pts}</span></li>
                ))}</ul>
              </div>
              <div className="space-y-2 text-xs">
                <h4 className="text-xs font-semibold uppercase text-gold">Key levels</h4>
                <div className="grid grid-cols-2 gap-1 font-mono">
                  <span>Prev day high {fmt(open.pdh)}</span><span>Prev day low {fmt(open.pdl)}</span>
                  <span>Opening range high {fmt(open.orh)}</span><span>Opening range low {fmt(open.orl)}</span>
                  <span>EMA 5/13/26 {fmt(open.e.e5)}/{fmt(open.e.e13)}/{fmt(open.e.e26)}</span><span>EMA 20/50 {fmt(open.e.e20)}/{fmt(open.e.e50)}</span>
                </div>
                {open.warnings.map(w => <p key={w} className="text-warn">• {w}</p>)}
              </div>
            </div>
            {open.options.length > 0 && (
              <table className="mt-2 w-full text-xs">
                <thead className="text-left text-muted-foreground"><tr>{["Contract", "Tag", "LTP", "Volume", "OI", "OI chg", "Spread %", "Liquidity"].map(h => <th key={h} className="px-2 py-1">{h}</th>)}</tr></thead>
                <tbody>{open.options.map(o => (
                  <tr key={o.symbol} className="border-t font-mono"><td className="px-2 py-1">{o.strike}{o.type}</td><td className="px-2">{o.tag}</td><td className="px-2">₹{fmt(o.ltp)}</td><td className="px-2">{fmt(o.volume)}</td><td className="px-2">{fmt(o.oi)}</td><td className="px-2">{fmt(o.oiChg)}</td><td className="px-2">{o.spreadPct ?? "—"}</td><td className={`px-2 ${o.liquid ? "text-bull" : "text-warn"}`}>{o.liquid ? "Liquid" : "Thin"}</td></tr>
                ))}</tbody>
              </table>
            )}
            <Button size="sm" variant="outline" onClick={() => void downloadXlsx([rowOf(open)], `fnostrike-${open.index}-${stamp()}`, open.index)}>Download Excel</Button>
          </>)}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
