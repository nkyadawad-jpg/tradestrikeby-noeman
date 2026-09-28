import { describe, expect, test } from "bun:test";
import { findFirstWaveConfirmation, validateWave2Structure } from "./hp-scan";

describe("Elliott Wave 0-1-2 validation", () => {
  test("accepts bullish and bearish Wave 2 retracements inside the valid zone", () => {
    expect(validateWave2Structure(100, 120, 108, "bull", 10)).toEqual({ valid: true, impulse: 20, retracementPct: 60 });
    expect(validateWave2Structure(120, 100, 112, "bear", 10)).toEqual({ valid: true, impulse: 20, retracementPct: 60 });
  });

  test("rejects Wave 2 when it crosses Point 0 or retraces too little", () => {
    expect(validateWave2Structure(100, 120, 99, "bull", 10).valid).toBe(false);
    expect(validateWave2Structure(100, 120, 115, "bull", 10).valid).toBe(false);
  });

  test("confirms only on the first completed close beyond the trigger", () => {
    expect(findFirstWaveConfirmation([108, 109, 110, 111], 1, 110, "bull")).toBe(3);
    expect(findFirstWaveConfirmation([112, 111, 110, 109], 1, 110, "bear")).toBe(3);
    expect(findFirstWaveConfirmation([108, 109, 110], 1, 110, "bull")).toBeNull();
  });
});