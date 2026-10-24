import { parseAaMaster, type AaInstrument } from "./aa-instruments";

const cache = new Map<string, { at: number; rows: AaInstrument[] }>();
export async function aaDirectory(segment: "NSE_CM" | "BSE_CM" | "NSE_FO" | "BSE_FO") {
  const cached = cache.get(segment);
  if (cached && Date.now() - cached.at < 6 * 3600_000) return cached.rows;
  const response = await fetch(`https://public.fyers.in/sym_details/${segment}.csv`, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("Fyers stock directory unavailable — retry shortly.");
  const rows = parseAaMaster(await response.text());
  if (!rows.length) throw new Error("Fyers stock directory is empty — retry shortly.");
  cache.set(segment, { at: Date.now(), rows });
  return rows;
}