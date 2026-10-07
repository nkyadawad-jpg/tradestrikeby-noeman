import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { scanOpen15, type Open15Row } from "@/lib/obo-open15.functions";
import { FNO_UNIVERSE } from "@/lib/fno-universe";
import { toast } from "sonner";
import { Loader2, Square } from "lucide-react";

const ok = (b: boolean) => <span className={b ? "text-bull" : "text-bear"}>{b ? "✓" : "✗"}</span>;

/** 15-minute opening strategy for intraday options: F&O stocks + option indices only. */
export function Open15Strategy() {
  const scan = useServerFn(scanOpen15);
  const [rsiMin, setRsiMin] = useState(60);
  const [volMult, setVolMult] = useState(1.5);
  const [onlyHits, setOnlyHits] = useState(true);
  const [rows, setRows] = useState<Open15Row[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const stop = useRef(false);

  async function run() {
    setRunning(true); stop.current = false; setRows([]); setProgress(0);
    const all = FNO_UNIVERSE; const acc: Open15Row[] = [];
    for (let i = 0; i < all.length && !stop.current; i += 10) {
      try {
        const r = await scan({ data: { symbols: all.slice(i, i + 10), rsiMin, volMult } });
        acc.push(...r.rows); setRows([...acc]);
        if (r.error) { toast.error(r.error); break; }
      } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
      setProgress(Math.min(all.length, i + 10));
    }
    setRunning(false);
    toast.success(`Scan done — ${acc.filter(r => r.ok).length} setups`);
  }

  const shown = (onlyHits ? rows.filter(r => r.ok) : rows).sort((a, b) => Number(b.ok) - Number(a.ok) || b.rsi - a.rsi);

  return (
    <Card className="border-border bg-panel">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">15-Minute Opening Strategy — Intraday Options (F&O stocks + indices)</CardTitle>
        <p className="text-xs text-muted-foreground">Today's opening 15M candle (9:15–9:30 IST): RSI above {rsiMin}, strong bullish candle (body ≥ 60% of range, close in top 30%), volume ≥ {volMult}× the average of the last 5 opening candles. Suggested contract: immediate OTM call. Index volume isn't supplied by Fyers, so indices skip the volume check.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label>RSI above<Input type="number" className="h-8 w-20" value={rsiMin} onChange={e => setRsiMin(+e.target.value || 60)} /></label>
          <label>Volume ×<Input type="number" step="0.1" className="h-8 w-20" value={volMult} onChange={e => setVolMult(+e.target.value || 0)} /></label>
          <label className="flex items-center gap-2"><Switch checked={onlyHits} onCheckedChange={setOnlyHits} />Only qualified</label>
          {running
            ? <Button size="sm" variant="outline" onClick={() => { stop.current = true; }}><Square className="h-3.5 w-3.5" />Stop ({progress}/{FNO_UNIVERSE.length})</Button>
            : <Button size="sm" onClick={() => void run()}>Scan {FNO_UNIVERSE.length} F&O names</Button>}
          {running && <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Underlying</TableHead><TableHead>Date</TableHead><TableHead>Open→Close</TableHead><TableHead>RSI</TableHead>
              <TableHead>Body / close pos</TableHead><TableHead>Vol ×</TableHead><TableHead>Checks R·C·V</TableHead><TableHead>Immediate OTM CE</TableHead><TableHead>Status</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {shown.map(r => (
                <TableRow key={r.underlying}>
                  <TableCell className="font-medium">{r.underlying} {r.isIndex && <Badge variant="outline" className="ml-1 text-[9px]">Index</Badge>}</TableCell>
                  <TableCell>{r.date}</TableCell>
                  <TableCell>{r.open.toFixed(2)} → {r.close.toFixed(2)}</TableCell>
                  <TableCell>{r.rsi}</TableCell>
                  <TableCell>{r.bodyPct}% / {r.closePos}%</TableCell>
                  <TableCell>{r.volRatio ?? "n/a"}</TableCell>
                  <TableCell className="space-x-1">{ok(r.checks.rsi)}{ok(r.checks.candle)}{ok(r.checks.volume)}</TableCell>
                  <TableCell>{r.option ? <span>{r.option.strike} CE · ₹{r.option.ltp} <span className="text-muted-foreground">({r.option.expiry})</span></span> : r.ok ? "Chain unavailable" : "—"}</TableCell>
                  <TableCell className={r.ok ? "text-bull" : "text-muted-foreground"}>{r.ok ? "BUY CE setup" : r.reason}</TableCell>
                </TableRow>
              ))}
              {!shown.length && <TableRow><TableCell colSpan={9} className="text-center text-xs text-muted-foreground">{running ? "Scanning…" : "No results yet — connect Fyers and run a scan after 9:30 AM IST."}</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
        <p className="text-[11px] text-muted-foreground">Research only — not advice. Use the opening candle low as a reference stop on the underlying; option premiums can fall fast.</p>
      </CardContent>
    </Card>
  );
}
