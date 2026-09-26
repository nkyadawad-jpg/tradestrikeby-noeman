import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { downloadJpeg, stamp } from "@/lib/exporters";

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
};

export function TradePoster({ d }: { d: PosterData }) {
  const ref = useRef<HTMLDivElement>(null);
  const bull = d.direction === "bull";
  const cell = (l: string, v: string, c = "") => (
    <div className="rounded-md border border-border bg-background/40 p-2">
      <div className="text-[9px] uppercase tracking-wide text-muted-foreground">{l}</div>
      <div className={`font-mono text-sm font-bold ${c}`}>{v}</div>
    </div>
  );
  const targets = [d.t1, d.t2, d.t3].filter((t): t is number => t != null);
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex items-center justify-between">
        <div className="text-[11px] uppercase text-gold">Trade plan poster</div>
        <Button size="sm" variant="outline" onClick={() => downloadJpeg(ref.current, `${d.filename}-${stamp()}`).then(() => toast.success("Poster downloaded")).catch(e => toast.error(String(e)))}>
          <Download className="mr-1.5 h-4 w-4" />Download poster
        </Button>
      </div>
      <div ref={ref} className="space-y-3 rounded-xl border-2 border-gold bg-panel p-5">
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
        <div className="text-[11px]"><span className="text-bear">Invalidates: </span>{d.invalidates}</div>
        <div className="flex justify-between border-t border-border pt-2 text-[9px] text-muted-foreground">
          <span>Candle {new Date(d.candleAt).toLocaleString("en-IN")}</span><span>Research only — not investment advice</span>
        </div>
      </div>
    </div>
  );
}
