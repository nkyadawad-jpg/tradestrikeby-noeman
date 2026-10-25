import { describe, expect, it } from "vitest";
import { analyzePti, outcomeOf } from "./pti-scan";
import { parsePtiResults, parsePtiMemory, writePtiStorage } from "./pti-storage";
import type { Candle } from "./indicators";

const bars = (n: number, step: number): Candle[] => Array.from({ length: n }, (_, i) => ({ t: Date.UTC(2025, 0, 1) + i * step, o: 100 + i * .15, c: 101 + i * .15, h: 102 + i * .15, l: 99 + i * .15, v: 1000 + i * 10 }));
function result() {
  const r = analyzePti("RELIANCE", true, bars(180, 86400_000), bars(80, 7 * 86400_000), bars(160, 4 * 3600_000), bars(100, 3600_000));
  if (!r) throw new Error("Expected an engine result");
  return r;
}
describe("PTI saved-data crash regression", () => {
  it("rejects malformed JSON and non-array saved values", () => {
    for (const raw of ["{", "null", "{}", '"old data"']) {
      expect(parsePtiResults(raw)).toEqual({ rows: [], skipped: 1 });
      expect(parsePtiMemory(raw)).toEqual({ rows: [], skipped: 1 });
    }
  });
  it("keeps valid engine results and skips incomplete entries that caused a render crash", () => {
    const r = result();
    const parsed = parsePtiResults(JSON.stringify([null, { symbol: "SWIGGY", score: 85, action: "ENTER / CONFIRMED" }, r]));
    expect(parsed.skipped).toBe(2);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.plan).toEqual(r.plan);
    expect(parsed.rows[0]?.chartEvidence).toEqual(r.chartEvidence);
  });
  it("retains pre-chart snapshots without inventing evidence", () => {
    const { chartEvidence, ...old } = result();
    expect(chartEvidence).toBeDefined();
    const parsed = parsePtiResults(JSON.stringify([{ ...old, chartEvidence: { broken: true } }]));
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.chartEvidence).toBeUndefined();
    expect(parsed.rows[0]?.price).toBe(old.price);
  });
  it("preserves valid memory including zero-session outcomes and skips incomplete records", () => {
    const r = result();
    const outcome = outcomeOf([], r.asOf, r.price, r.direction, r.plan.invalidation);
    const parsed = parsePtiMemory(JSON.stringify([{ id: "bad", r: {} }, { id: "kept", detectedAt: r.asOf, life: "DETECTED", r, outcome }]));
    expect(parsed.skipped).toBe(1);
    expect(parsed.rows[0]?.outcome).toEqual(outcome);
    expect(parsed.rows[0]?.r.symbol).toBe("RELIANCE");
  });
  it("does not throw or lose in-memory results when device storage is full", () => {
    const rows = [result()];
    const full = { setItem() { throw new Error("QuotaExceededError"); } };
    expect(writePtiStorage(full, "pti-results", rows)).toBe(false);
    expect(rows).toHaveLength(1);
  });
});