import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Plug, RefreshCw, Check, X, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { toast } from "sonner";
import { fyersStatus } from "@/lib/obo.functions";
import { scanIndexStrike, IS_INDICES, type IsSignal } from "@/lib/indexstrike.functions";
import { TradePoster } from "@/components/TradePoster";
import { downloadXlsx, stamp } from "@/lib/exporters";

const fmt = (x: number | null | undefined) => x == null ? "—" : x.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const rowOf = (s: IsSignal) => ({
  Index: s.index, Bias15M: s.bias, Regime: s.regime, Action: s.action, State: s.state, Grade: s.grade, Score: s.score, Setup: s.setup,
  "Live price": s.ltp ?? "", "Signal close (5M)": s.price, Entry: s.entry, Stop: s.stop, "T1 (1:1)": s.t1, "T2 (1:2)": s.t2, "T3 (1:3)": s.t3 ?? "",
  VWAP: s.vwap, "Opening range high": s.orh ?? "", "Opening range low": s.orl ?? "", "Prev day high": s.pdh ?? "", "Prev day low": s.pdl ?? "",
  "RSI 5M": s.rsi5, "RSI 15M": s.rsi15, Options: s.options.map(o => `${o.tag} ${o.strike}${o.type} ₹${o.ltp}${o.liquid ? "" : " (thin)"}`).join("; "),
  Reasons: s.notes.join("; "), Warnings: s.warnings.join("; "), "Candle time": new Date(s.asOf).toLocaleString("en-IN"),
});

export function IndexStrike() {
  const status = useServerFn(fyersStatus);
  const scan = useServerFn(scanIndexStrike);
  const [connected, setConnected] = useState(false);
  const [sel, setSel] = useState<string[]>(IS_INDICES.map(i => i.label));
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sigs, setSigs] = useState<IsSignal[]>([]);
  const [missing, setMissing] = useState<{ index: string; reason: string }[]>([]);
  const [at, setAt] = useState<number | null>(null);
  const [open, setOpen] = useState<IsSignal | null>(null);
  const busyRef = useRef(false);

  useEffect(() => { status().then(r => setConnected(r.connected)).catch(() => {}); }, [status]);

  async function run(quiet = false) {
    if (busyRef.current) return;
    if (!sel.length) return toast.error("Pick at least one index");
    busyRef.current = true; setBusy(true);
    try {
      const r = await scan({ data: { indices: sel, options: true } });
      setSigs(r.signals); setMissing(r.missing); setAt(r.at);
    } catch (e) { if (!quiet) toast.error(e instanceof Error ? e.message : "Scan failed"); setAuto(false); }
    finally { busyRef.current = false; setBusy(false); }
  }

  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => void run(true), 60_000);
    return () => clearInterval(id);
  }, [auto, sel]);

  const tone = (s: IsSignal) => s.action === "BUY CALL" ? "text-bull" : s.action === "BUY PUT" ? "text-bear" : "text-muted-foreground";
  const gradeCls = (g: string) => g === "A+" ? "border-bull/30 bg-bull/15 text-bull" : g === "A" ? "border-gold/30 bg-gold/15 text-gold" : g === "WATCH" ? "border-warn/30 text-warn" : "text-muted-foreground";

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle>INDEXSTRIKE INTRADAY</CardTitle>
        <p className="text-xs font-semibold text-gold">NIFTY 50 • SENSEX • NIFTY MIDCAP SELECT • NIFTY NEXT 50</p>
        <p className="text-xs text-muted-foreground">15-minute direction + 5-minute trigger · completed candles only · CALL/PUT buying candidates · analysis only, no orders placed</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant={connected ? "outline" : "default"} size="sm">
            <a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Fyers connected — reconnect" : "Connect Fyers"}</a>
          </Button>
          <Badge variant="outline" className={connected ? "border-bull/30 bg-bull/15 text-bull" : "border-bear/30 bg-bear/15 text-bear"}>{connected ? "Fyers live" : "Fyers not connected"}</Badge>
          {IS_INDICES.map(i => (
            <Button key={i.label} size="sm" variant={sel.includes(i.label) ? "default" : "outline"}
              onClick={() => setSel(s => s.includes(i.label) ? s.filter(x => x !== i.label) : [...s, i.label])}>{i.label}</Button>
          ))}
          <Button size="sm" variant="outline" onClick={() => setSel(IS_INDICES.map(i => i.label))}>All indices</Button>
          <Button size="sm" onClick={() => void run()} disabled={busy}>{busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}Scan</Button>
          <Button size="sm" variant={auto ? "default" : "outline"} onClick={() => setAuto(a => !a)}>Auto-refresh 1 min {auto ? "ON" : "OFF"}</Button>
          {at && <span className="text-xs text-muted-foreground">Last updated {new Date(at).toLocaleTimeString("en-IN")}</span>}
          {sigs.length > 0 && <Button size="sm" variant="outline" className="ml-auto" onClick={() => void downloadXlsx(sigs.map(rowOf), `indexstrike-${stamp()}`, "IndexStrike")}>Excel (all)</Button>}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {sigs.map(s => (
            <button key={s.index} onClick={() => setOpen(s)} className="rounded-lg border bg-panel p-3 text-left hover:border-gold/40">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold">{s.index}</div>
                <Badge variant="outline" className={gradeCls(s.grade)}>{s.grade} · {s.score}</Badge>
              </div>
              <div className={`mt-1 flex items-center gap-1.5 text-sm font-bold ${tone(s)}`}>
                {s.bias === "BULLISH" ? <TrendingUp className="h-4 w-4" /> : s.bias === "BEARISH" ? <TrendingDown className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
                {s.action} <span className="text-xs font-normal text-muted-foreground">· {s.state} · {s.setup}</span>
              </div>
              <div className="mt-1 text-xs text-muted-foreground">15M {s.bias} ({s.regime}) · RSI 5M {s.rsi5} · VWAP {fmt(s.vwap)}</div>
              <div className="mt-1 font-mono text-xs">Live {fmt(s.ltp ?? s.price)}{s.ltpChg != null && <span className={s.ltpChg >= 0 ? "text-bull" : "text-bear"}> {s.ltpChg >= 0 ? "+" : ""}{s.ltpChg}%</span>}</div>
              {s.action !== "NO TRADE" && (
                <div className="mt-2 grid grid-cols-5 gap-1 font-mono text-[11px]">
                  {([["Entry", s.entry, ""], ["Stop", s.stop, "text-bear"], ["T1 1:1", s.t1, "text-bull"], ["T2 1:2", s.t2, "text-bull"], ["T3 1:3", s.t3, "text-bull"]] as const).map(([l, v, c]) => (
                    <div key={l} className="rounded border p-1"><div className="text-[9px] text-muted-foreground">{l}</div><div className={c}>{fmt(v)}</div></div>
                  ))}
                </div>
              )}
              {s.options[0] && <div className="mt-2 text-xs">Contract: <span className="font-mono text-gold">{s.options[0].tag} {s.options[0].strike}{s.options[0].type} ₹{fmt(s.options[0].ltp)}</span></div>}
              {s.warnings[0] && <div className="mt-1 text-[11px] text-warn">{s.warnings[0]}</div>}
            </button>
          ))}
        </div>
        {!sigs.length && <p className="py-6 text-center text-xs text-muted-foreground">{busy ? "Analysing indices…" : connected ? "Press Scan to analyse the four indices." : "Connect Fyers to analyse live index data."}</p>}
        {missing.length > 0 && <p className="text-xs text-warn">Skipped: {missing.map(m => `${m.index} (${m.reason})`).join(" · ")}</p>}
        <p className="text-[11px] text-muted-foreground">Scores are ranking thresholds (A+ ≥85, A ≥75, Watch ≥65), not win probabilities. Targets are not guaranteed — you decide whether to trade.</p>
      </CardContent>

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          {open && (<>
            <DialogHeader><DialogTitle>{open.index} — {open.action}</DialogTitle></DialogHeader>
            {open.action !== "NO TRADE" && (
              <TradePoster d={{
                module: "IndexStrike Intraday", symbol: open.index, subtitle: `${open.setup} · 15M ${open.bias} · 5M trigger`,
                direction: open.action === "BUY CALL" ? "bull" : "bear", badge: open.action, score: open.score, grade: open.grade,
                entry: open.entry, entryType: "Underlying trigger", entryNote: "Completed 5M candle close", stop: open.stop, t1: open.t1, t2: open.t2, t3: open.t3,
                risk: Math.abs(open.entry - open.stop), rr1: 1, rr2: 2, current: open.ltp ?? open.price,
                stats: [["VWAP", fmt(open.vwap)], ["RSI 5M", String(open.rsi5)], ["RSI 15M", String(open.rsi15)], ["State", open.state], ...(open.options[0] ? [["Contract", `${open.options[0].strike}${open.options[0].type} ₹${fmt(open.options[0].ltp)}`] as [string, string]] : [])],
                invalidates: `5M close ${open.action === "BUY CALL" ? "below" : "above"} ${fmt(open.stop)} or the 5M 50 EMA ${fmt(open.e.e50)}`,
                candleAt: open.asOf, filename: `indexstrike-${open.index.replace(/\s+/g, "-")}`,
                chart: { candles: open.chart, timeframe: "5M", points: [], nextWave: open.action, confidence: open.score },
              }} />
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase text-gold">Index confluence score</h4>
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
            <Button size="sm" variant="outline" onClick={() => void downloadXlsx([rowOf(open)], `indexstrike-${open.index.replace(/\s+/g, "-")}-${stamp()}`, open.index)}>Download Excel</Button>
          </>)}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
