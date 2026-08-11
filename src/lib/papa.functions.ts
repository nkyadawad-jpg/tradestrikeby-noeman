import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { PapaHit } from "./papa-scan";
import { PAPA_UNIVERSE, runPapaScan, type PapaScanResult } from "./papa-scan.server";

export type { PapaHit, PapaScanResult };

export const scanPapaSetups = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({ symbols: z.array(z.string().min(1).max(20)).max(200).optional() }).parse(input ?? {}),
  )
  .handler(async ({ data }): Promise<PapaScanResult> => {
    const universe = data.symbols?.length ? data.symbols.map((s) => s.trim().toUpperCase()) : PAPA_UNIVERSE;
    return runPapaScan(universe);
  });
