import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { Analysis } from "@/lib/indicators";
import { RefreshCw, Zap } from "lucide-react";

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bull" | "bear" | "warn" }) {
  return (
    <div className="rounded border border-border bg-background/40 p-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div
        className={`font-mono text-sm font-semibold ${
          tone === "bull" ? "text-bull" : tone === "bear" ? "text-bear" : tone === "warn" ? "text-warn" : ""
        }`}
      >
        {value}
      </div>
    </div>
  );
}

export function LiveAnalysis({
  data,
  loading,
  onRefresh,
  onApply,
  onUseSetup,
}: {
  data: Analysis;
  loading: boolean;
  onRefresh: () => void;
  onApply: () => void;
  onUseSetup: () => void;
}) {
  const up = data.changePct >= 0;
  const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return (
    <Card className="bg-panel border-border">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-mono">{data.symbol}</CardTitle>
            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{data.name}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onRefresh} disabled={loading} aria-label="Refresh quote">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-end gap-2">
          <span className="font-mono text-2xl font-bold">
            {data.currency === "INR" ? "₹" : ""}
            {fmt(data.price)}
          </span>
          <span className={`font-mono text-sm ${up ? "text-bull" : "text-bear"}`}>
            {up ? "+" : ""}
            {data.changePct}% <span className="text-muted-foreground">{data.viewTf}</span>
          </span>
        </div>
        <p className="font-mono text-[10px] text-muted-foreground">
          {data.timeframe} · as of {new Date(data.asOf).toLocaleString("en-IN")} · delayed 15m
        </p>


        <div className="grid grid-cols-3 gap-2">
          <Stat label="RSI 14" value={String(data.rsi)} tone={data.rsi > 60 ? "bull" : data.rsi < 40 ? "bear" : undefined} />
          <Stat label="Stoch K/D" value={`${data.stoch.k}/${data.stoch.d}`} />
          <Stat label="MACD hist" value={String(data.macd.hist)} tone={data.macd.hist > data.macd.prevHist ? "bull" : "bear"} />
          <Stat label="Vol vs avg" value={`${data.volRatio}×`} tone={data.volRatio > 1.5 ? "warn" : undefined} />
          <Stat label="ATR" value={fmt(data.atr)} />
          <Stat label="Retrace" value={`${data.fibRetracement}%`} tone={data.fibRetracement > 61.8 ? "warn" : "bull"} />
          <Stat label="Support" value={fmt(data.support)} tone="bull" />
          <Stat label="Resistance" value={fmt(data.resistance)} tone="bear" />
          <Stat label="52w H/L" value={`${fmt(data.weekHigh52)}/${fmt(data.weekLow52)}`} />
        </div>

        <div>
          <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">EMA ladder</div>
          <div className="flex flex-wrap gap-1">
            {Object.entries(data.ema).map(([p, v]) => (
              <Badge
                key={p}
                variant="outline"
                className={`font-mono text-[10px] ${data.price > v ? "border-bull/50 text-bull" : "border-bear/50 text-bear"}`}
              >
                {p}: {fmt(v)}
              </Badge>
            ))}
          </div>
        </div>

        <div className="rounded-md border border-border bg-background/40 p-2">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Latest {data.viewTf.toLowerCase()} candle</div>
          <div className="text-sm">{data.candlePattern}</div>
        </div>


        <Separator />
        <div>
          <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Detected signals</div>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {data.reasons.map((r, i) => (
              <li key={i} className="flex gap-1.5">
                <span className="text-gold">•</span>
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-md border border-gold/40 bg-gold/10 p-2">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Suggested {data.suggested.side} · R:R 1:{data.suggested.rr}
          </div>
          <div className="mt-1 grid grid-cols-3 gap-2 font-mono text-xs">
            <Stat label="Entry" value={fmt(data.suggested.entry)} />
            <Stat label="Stop" value={fmt(data.suggested.stop)} tone="bear" />
            <Stat label="Target" value={fmt(data.suggested.target)} tone="bull" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="outline" onClick={onApply}>
            <Zap className="mr-1 h-4 w-4" /> Auto-tick
          </Button>
          <Button size="sm" className="bg-gold text-primary-foreground hover:bg-gold/90" onClick={onUseSetup}>
            Use setup
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
