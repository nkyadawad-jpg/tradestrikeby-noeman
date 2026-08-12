import { useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useServerFn } from "@tanstack/react-start";
import { scanPapaSetups, type PapaHit } from "@/lib/papa.functions";
import { toast } from "sonner";
import { RefreshCw, Loader2, TrendingUp, TrendingDown, LineChart, Info } from "lucide-react";
import { ExportButtons } from "@/components/ExportButtons";
import { appendScanLog } from "@/lib/trade-log";

const GLOSSARY: [string, string][] = [
  ["BB / BBC", "Bollinger Band · band challenge (BBC-U upside, BBC-D downside)"],
  ["ADX", "Trend strength with +DI / -DI direction (skipped below 15)"],
  ["AAA (Ungali)", "BB challenge + ADX direction + RSI aligning together"],
  ["TLBO / TLBD", "Trendline breakout / breakdown, confirmed by BBC + AAA"],
  ["BKP / BKT", "Double bottom (bullish) / double top (bearish) counter-attack"],
];

function PatternBadge({ p }: { p: PapaHit["patterns"][number] }) {
  const tone =
    p === "TLBO" || p === "BKP" ? "border-bull/50 text-bull bg-bull/10"
      : p === "TLBD" || p === "BKT" ? "border-bear/50 text-bear bg-bear/10"
      : "border-gold/50 text-gold bg-gold/10";
  return <Badge variant="outline" className={`${tone} font-mono text-[10px]`}>{p}</Badge>;
}

export function PapaScanner({ onScreen }: { onScreen: (symbol: string) => void }) {
  const scan = useServerFn(scanPapaSetups);
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState<PapaHit[] | null>(null);
  const [meta, setMeta] = useState<{ scanned: number; failed: number; ranAt: number } | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const exportRows = () =>
    (hits ?? []).map(h => ({
      Symbol: h.symbol,
      Name: h.name,
      Bias: h.bias === "bull" ? "Bullish" : "Bearish",
      Setup: h.setup,
      Patterns: h.patterns.join(", "),
      Price: h.price,
      "Change %": h.changePct,
      RSI: h.rsi,
      ADX: h.adx,
      "+DI": h.plusDi,
      "-DI": h.minusDi,
      "BB status": h.bb,
      "Vol vs avg": h.volRatio,
      Triggers: h.triggers.join(" | "),
    }));

  async function refresh() {
    setBusy(true);
    try {
      const res = await scan({ data: {} });
      setHits(res.hits);
      setMeta({ scanned: res.scanned, failed: res.failed, ranAt: res.ranAt });
      appendScanLog(res.hits.map(h => ({
        kind: "pa-scan" as const,
        symbol: h.symbol,
        label: h.name,
        setup: h.setup,
        patterns: h.patterns.join(", "),
        bias: h.bias === "bull" ? "Bullish" : "Bearish",
        price: h.price,
        rsi: h.rsi,
        adx: h.adx,
        bb: h.bb,
        notes: h.triggers.join(" | "),
      })));
      toast.success(`${res.hits.length} setup${res.hits.length === 1 ? "" : "s"} found across ${res.scanned} stocks`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Scan failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="bg-panel border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="text-sm uppercase tracking-wide text-gold">PA — Price Action Scan</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Scans the top 500 NSE stocks by market cap on the latest daily candle for AAA/Ungali, TLBO, TLBD, BKT and BKP setups.
              </p>
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
            <Button onClick={() => void refresh()} disabled={busy} className="h-11 w-full bg-gold text-primary-foreground hover:bg-gold/90 sm:h-10 sm:w-auto">
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
              {busy ? "Scanning…" : "Refresh scan"}
            </Button>
            <ExportButtons targetRef={resultsRef} rows={exportRows} filename="pa-price-action-scan" sheet="PA Scan" className="h-11 sm:h-10" />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-1.5 sm:grid-cols-2">
            {GLOSSARY.map(([k, v]) => (
              <div key={k} className="flex gap-2 rounded-md border border-border bg-background/40 p-2 text-[11px]">
                <Info className="mt-0.5 h-3 w-3 shrink-0 text-gold" />
                <span><span className="font-mono font-semibold">{k}</span> — {v}</span>
              </div>
            ))}
          </div>
          {meta && (
            <p className="font-mono text-[11px] text-muted-foreground">
              Last run {new Date(meta.ranAt).toLocaleString("en-IN")} · {meta.scanned} stocks scanned
              {meta.failed > 0 && <span className="text-warn"> · {meta.failed} unavailable</span>}
            </p>
          )}
        </CardContent>
      </Card>

      {hits && hits.length === 0 && (
        <Card className="bg-panel border-border">
          <CardContent className="p-10 text-center text-sm text-muted-foreground">
            No stock matches the setup rules on the latest daily candle. Refresh after the next close.
          </CardContent>
        </Card>
      )}

      <div ref={resultsRef} className="space-y-4">
      {hits && hits.length > 0 && (
        <Card className="bg-panel border-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm uppercase tracking-wide text-gold">
              {hits.length} stock{hits.length === 1 ? "" : "s"} matching
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {hits.map(h => (
              <div key={h.symbol} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold">{h.symbol}</span>
                  <Badge className={`${h.bias === "bull" ? "bg-bull" : "bg-bear"} text-primary-foreground text-[10px]`}>
                    {h.bias === "bull" ? <TrendingUp className="mr-1 h-3 w-3" /> : <TrendingDown className="mr-1 h-3 w-3" />}
                    {h.bias === "bull" ? "Bullish" : "Bearish"}
                  </Badge>
                  <Badge variant="outline" className="text-[10px]">{h.setup}</Badge>
                  {h.patterns.map(p => <PatternBadge key={p} p={p} />)}
                  <span className={`ml-auto font-mono text-xs ${h.changePct >= 0 ? "text-bull" : "text-bear"}`}>
                    ₹{h.price.toLocaleString("en-IN")} ({h.changePct >= 0 ? "+" : ""}{h.changePct}%)
                  </span>
                </div>
                <p className="mt-1 line-clamp-1 text-[11px] text-muted-foreground">{h.name}</p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <Cell label="RSI" value={String(h.rsi)} tone={h.rsi > 60 ? "bull" : h.rsi < 40 ? "bear" : undefined} />
                  <Cell label="ADX" value={h.adx < 15 ? `${h.adx} (weak)` : String(h.adx)} />
                  <Cell label="+DI / -DI" value={`${h.plusDi} / ${h.minusDi}`} />
                  <Cell label="BB status" value={h.bb} tone={h.bb === "BBC-U" ? "bull" : h.bb === "BBC-D" ? "bear" : undefined} />
                  <Cell label="Vol vs avg" value={`${h.volRatio}×`} />
                </div>
                <ul className="mt-2 space-y-1 text-[11px] text-muted-foreground">
                  {h.triggers.map((t, i) => (
                    <li key={i} className="flex gap-1.5"><span className="text-gold">•</span><span>{t}</span></li>
                  ))}
                </ul>
                <Button variant="outline" size="sm" className="mt-2 h-9 w-full sm:w-auto" onClick={() => onScreen(h.symbol)}>
                  <LineChart className="mr-1.5 h-4 w-4" /> Screen {h.symbol}
                </Button>
              </div>
            ))}
            <Separator />
            <p className="text-[11px] text-muted-foreground">
              Bands 20,2 · ADX 14 · RSI 14 · Stochastic 14,3,3. Educational use only — not investment advice.
            </p>
          </CardContent>
        </Card>
      )}
      </div>
    </div>
  );
}

function Cell({ label, value, tone }: { label: string; value: string; tone?: "bull" | "bear" }) {
  return (
    <div className="rounded border border-border bg-background/40 p-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`font-mono text-xs font-semibold ${tone === "bull" ? "text-bull" : tone === "bear" ? "text-bear" : ""}`}>{value}</div>
    </div>
  );
}
