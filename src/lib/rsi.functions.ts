import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { DEFAULT_RSI_CONFIG, type RsiConfig, type RsiHit } from "./rsi-setups";
import { RSI_UNIVERSE, runRsiScan, type RsiScanResult } from "./rsi-setups.server";

export type { RsiHit, RsiScanResult };

const zone = z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]);

export const scanRsiSetups = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        symbols: z.array(z.string().min(1).max(20)).max(600).optional(),
        bias: z.enum(["bull", "bear", "both"]).default("both"),
        config: z
          .object({
            weekly60: zone,
            weekly40: zone,
            daily40: zone,
            daily50: zone,
            daily60: zone,
            weeklyPeakMin: z.number().min(50).max(95),
            weeklyTroughMax: z.number().min(5).max(50),
            dailyPeakMin: z.number().min(50).max(95),
            dailyTroughMax: z.number().min(5).max(50),
            minScore: z.number().min(0).max(100),
          })
          .partial()
          .optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }): Promise<RsiScanResult> => {
    const universe = data.symbols?.length ? data.symbols.map((s) => s.trim().toUpperCase()) : RSI_UNIVERSE;
    const cfg: RsiConfig = { ...DEFAULT_RSI_CONFIG, ...(data.config ?? {}) } as RsiConfig;
    return runRsiScan(universe, data.bias, cfg);
  });
