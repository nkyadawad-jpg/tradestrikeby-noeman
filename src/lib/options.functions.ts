import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type OptionIdea = {
  action: "BUY CALL" | "BUY PUT";
  underlying: string;
  spot: number | null;
  strike: number | null;
  expiry: string;
  lotSize: number | null;
  iv: number | null;
  premiumEntry: number | null;
  premiumTarget: number | null;
  premiumStop: number | null;
  holdingDays: number | null;
  targetDate: string;
  confidence: number | null;
  rationale: string;
  warnings: string[];
};

const GATEWAY = "https://ai.gateway.lovable.dev/v1/chat/completions";

export const analyzeOptionChain = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        image: z.string().min(100).max(12_000_000),
        symbol: z.string().min(1).max(30),
        spot: z.number().optional(),
        bias: z.enum(["long", "short", "unknown"]).default("unknown"),
        rrTarget: z.number().min(0.5).max(20).default(3),
        context: z.string().max(2000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<OptionIdea> => {
    const key = process.env["LOVABLE_API_KEY"];
    if (!key) throw new Error("AI is not configured for this project yet.");

    const today = new Date().toISOString().slice(0, 10);
    const system = [
      "You are an options analyst for Indian (NSE) and global equity options.",
      "You only ever recommend BUYING options — long CALL or long PUT. Never suggest writing/selling options or spreads.",
      "Read the uploaded option chain screenshot: strikes, LTP/premium, IV, OI, change in OI, expiry, lot size.",
      "Pick ONE strike (prefer ATM or 1 strike OTM with healthy OI and reasonable IV).",
      "Estimate a realistic premium target using the requested reward:risk on the premium, the option's delta-implied move, and IV.",
      "Estimate holding period in TRADING days and a probability (0-100) of hitting the target inside that window; be conservative and account for theta decay.",
      `Today is ${today}. Compute targetDate as a calendar date (YYYY-MM-DD) roughly holdingDays trading days ahead, never after expiry.`,
      "If a value is not readable in the screenshot, return null for it and add a short warning.",
      "Reply with JSON only, no prose, matching exactly:",
      `{"action":"BUY CALL"|"BUY PUT","underlying":string,"spot":number|null,"strike":number|null,"expiry":string,"lotSize":number|null,"iv":number|null,"premiumEntry":number|null,"premiumTarget":number|null,"premiumStop":number|null,"holdingDays":number|null,"targetDate":string,"confidence":number|null,"rationale":string,"warnings":string[]}`,
    ].join("\n");

    const user = [
      `Underlying: ${data.symbol}`,
      data.spot ? `Spot / last price: ${data.spot}` : "",
      `Technical bias from the screener: ${data.bias === "long" ? "bullish (prefer CALL)" : data.bias === "short" ? "bearish (prefer PUT)" : "unclear — decide from the chain"}`,
      `Desired reward:risk on the option premium: 1:${data.rrTarget}`,
      data.context ? `Extra screener context: ${data.context}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const res = await fetch(GATEWAY, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        "Lovable-API-Key": key,
      },
      body: JSON.stringify({
        model: "google/gemini-3.6-flash",
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: [
              { type: "text", text: user },
              { type: "image_url", image_url: { url: data.image } },
            ],
          },
        ],
        response_format: { type: "json_object" },
      }),
    });

    if (res.status === 429) throw new Error("AI rate limit hit — try again in a moment.");
    if (res.status === 402) throw new Error("AI credits exhausted for this workspace.");
    if (!res.ok) throw new Error(`Could not analyse the option chain (${res.status}).`);

    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = json.choices?.[0]?.message?.content ?? "";
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("The AI response could not be read. Try a clearer screenshot.");

    const parsed = JSON.parse(match[0]) as Partial<OptionIdea>;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

    return {
      action: parsed.action === "BUY PUT" ? "BUY PUT" : "BUY CALL",
      underlying: String(parsed.underlying ?? data.symbol),
      spot: num(parsed.spot) ?? data.spot ?? null,
      strike: num(parsed.strike),
      expiry: String(parsed.expiry ?? "—"),
      lotSize: num(parsed.lotSize),
      iv: num(parsed.iv),
      premiumEntry: num(parsed.premiumEntry),
      premiumTarget: num(parsed.premiumTarget),
      premiumStop: num(parsed.premiumStop),
      holdingDays: num(parsed.holdingDays),
      targetDate: String(parsed.targetDate ?? "—"),
      confidence: num(parsed.confidence),
      rationale: String(parsed.rationale ?? ""),
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings.map(String).slice(0, 6) : [],
    };
  });
