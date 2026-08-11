import { useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useServerFn } from "@tanstack/react-start";
import { analyzeOptionChain, type OptionIdea } from "@/lib/options.functions";
import { toast } from "sonner";
import { Upload, Loader2, ImageIcon, FileSpreadsheet, TrendingUp, TrendingDown, CalendarClock } from "lucide-react";
import { parseChainCsv, isCsvFile } from "@/lib/chain-csv";
import { scoreChain, buildPlan } from "@/lib/chain-scoring";

function Cell({ label, value, tone }: { label: string; value: string; tone?: "bull" | "bear" | "warn" }) {
  return (
    <div className="rounded-md border border-border bg-background/40 p-2.5">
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

export function OptionTradeModule({
  symbol,
  spot,
  bias,
  rrTarget,
  context,
}: {
  symbol: string;
  spot?: number;
  bias: "long" | "short" | "unknown";
  rrTarget: number;
  context?: string;
}) {
  const run = useServerFn(analyzeOptionChain);
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [idea, setIdea] = useState<OptionIdea | null>(null);
  const [source, setSource] = useState<"image" | "csv">("image");

  async function onPick(file: File) {
    if (!symbol.trim()) { toast.error("Screen a symbol first"); return; }
    if (isCsvFile(file)) { await onPickCsv(file); return; }
    if (file.size > 8_000_000) { toast.error("Image too large — keep it under 8 MB"); return; }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("Could not read the file"));
      r.readAsDataURL(file);
    });
    setPreview(dataUrl);
    setSource("image");
    setLoading(true);
    setIdea(null);
    try {
      const res = await run({
        data: { image: dataUrl, symbol: symbol.trim().toUpperCase(), spot, bias, rrTarget, context },
      });
      setIdea(res);
      toast.success(`${res.action} suggested on ${res.underlying}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not analyse the option chain");
    } finally {
      setLoading(false);
    }
  }

  /** CSV path: parse the export locally, then score it with the same chain logic. */
  async function onPickCsv(file: File) {
    setLoading(true);
    setPreview(null);
    setIdea(null);
    setSource("csv");
    try {
      const read = parseChainCsv(await file.text(), file.name, symbol.trim().toUpperCase());
      const chain = scoreChain(read, null);
      const direction: "call" | "put" =
        chain.direction !== "none" ? chain.direction : bias === "short" ? "put" : "call";
      const plan = buildPlan(read, direction, rrTarget);
      if (!plan) throw new Error("The CSV had no usable premium data for a trade plan");
      setIdea({
        action: plan.action,
        underlying: read.underlying === "UNKNOWN" ? symbol.trim().toUpperCase() : read.underlying,
        spot: read.spot ?? spot ?? null,
        strike: plan.strike,
        expiry: read.expiryLabel,
        lotSize: plan.lotSize,
        iv: plan.iv,
        premiumEntry: plan.premiumEntry,
        premiumTarget: plan.premiumTarget,
        premiumStop: plan.premiumStop,
        holdingDays: plan.holdingDays,
        targetDate: plan.targetDate,
        confidence: plan.confidence,
        rationale: chain.notes.join(" · "),
        warnings: read.warnings,
      });
      toast.success(`${plan.action} suggested from ${file.name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read the CSV");
    } finally {
      setLoading(false);
    }
  }

  const isCall = idea?.action === "BUY CALL";
  const n = (v: number | null, prefix = "") => (v === null ? "—" : `${prefix}${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

  return (
    <Card className="bg-panel border-border">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm uppercase tracking-wide text-gold">Options trade — buy only</CardTitle>
        <p className="text-xs text-muted-foreground">
          Upload an option chain screenshot or .csv export for {symbol || "the selected stock"}. Long CALL or long PUT only — no option selling.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <input
          ref={fileRef}
          type="file"
          accept="image/*,.csv,text/csv"
          className="hidden"
          onChange={e => {
            const f = e.target.files?.[0];
            if (f) void onPick(f);
            e.target.value = "";
          }}
        />
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Button
            variant="outline"
            className="h-12 justify-center border-dashed"
            onClick={() => fileRef.current?.click()}
            disabled={loading}
          >
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            {loading ? "Reading chain…" : "Upload option chain screenshot or CSV"}
          </Button>
          {(preview || (idea && source === "csv")) && (
            <div className="flex h-12 items-center gap-2 rounded-md border border-border bg-background/40 px-3 text-xs text-muted-foreground">
              {source === "csv" ? <FileSpreadsheet className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}
              {source === "csv" ? "CSV parsed" : "Screenshot attached"}
            </div>
          )}
        </div>

        {preview && (
          <img src={preview} alt={`Uploaded option chain for ${symbol}`} className="max-h-56 w-full rounded-md border border-border object-contain" />
        )}

        {idea && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={`${isCall ? "bg-bull" : "bg-bear"} text-primary-foreground`}>
                {isCall ? <TrendingUp className="mr-1 h-3 w-3" /> : <TrendingDown className="mr-1 h-3 w-3" />}
                {idea.action}
              </Badge>
              <span className="font-mono text-sm font-semibold">{idea.underlying}</span>
              <Badge variant="outline" className="font-mono text-[10px]">Expiry {idea.expiry}</Badge>
              {idea.confidence !== null && (
                <Badge variant="outline" className={`font-mono text-[10px] ${idea.confidence >= 60 ? "border-bull text-bull" : "border-warn text-warn"}`}>
                  {idea.confidence}% confidence
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Cell label="Strike" value={n(idea.strike)} />
              <Cell label="Lot size" value={n(idea.lotSize)} />
              <Cell label="IV" value={idea.iv === null ? "—" : `${idea.iv}%`} />
              <Cell label="Premium entry" value={n(idea.premiumEntry, "₹")} />
              <Cell label="Premium target" value={n(idea.premiumTarget, "₹")} tone="bull" />
              <Cell label="Premium stop" value={n(idea.premiumStop, "₹")} tone="bear" />
            </div>

            <div className="rounded-md border border-gold/40 bg-gold/10 p-3">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-muted-foreground">
                <CalendarClock className="h-3.5 w-3.5" /> Holding window
              </div>
              <div className="mt-1 font-mono text-sm">
                {idea.holdingDays === null ? "—" : `${idea.holdingDays} trading days`} · target by{" "}
                <span className="font-semibold text-gold">{idea.targetDate}</span>
              </div>
              {idea.confidence !== null && (
                <div className="mt-1 text-xs text-muted-foreground">
                  ~{idea.confidence}% chance of hitting {n(idea.premiumTarget, "₹")} within that window.
                </div>
              )}
            </div>

            {idea.rationale && (
              <>
                <Separator />
                <p className="text-xs leading-relaxed text-muted-foreground">{idea.rationale}</p>
              </>
            )}

            {idea.warnings.length > 0 && (
              <ul className="space-y-1 text-xs text-warn">
                {idea.warnings.map((w, i) => (
                  <li key={i}>• {w}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {!idea && !loading && (
          <p className="text-xs text-muted-foreground">
            Tip: capture the full chain with strikes, LTP, IV and OI columns plus the expiry header — or upload the broker .csv export for an exact read.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
