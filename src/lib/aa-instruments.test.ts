import { describe, expect, it } from "vitest";
import { aaFutures, loadAaHistory, matchAaInstruments, parseAaMaster } from "./aa-instruments";

const csv = '101,SWIGGY LIMITED,0,1,.05,INE00H001014,session,2026-10-23,,NSE:SWIGGY-EQ,10,10,27066,SWIGGY,27066,-1,XX,101,None\n121,"SWIGGY, LIMITED",0,1,.05,INE00H001014,session,2026-10-23,,BSE:SWIGGY-A,12,10,544285,SWIGGY,544285,-1,XX,121,None';
describe("Ask Analyst equity coverage", () => {
  it("resolves SWIGGY on both NSE and BSE with actual exchange suffixes", () => {
    const rows = matchAaInstruments(parseAaMaster(csv), "SWIGGY");
    expect(rows.map(r => r.fy)).toEqual(["NSE:SWIGGY-EQ", "BSE:SWIGGY-A"]);
    expect(matchAaInstruments(rows, "544285")[0]?.fy).toBe("BSE:SWIGGY-A");
    expect(matchAaInstruments(rows, "BSE:SWIGGY-A")[0]?.exchange).toBe("BSE");
  });
  it("selects actual unexpired SWIGGY futures from the directory", () => {
    const equity = parseAaMaster(csv)[0];
    if (!equity) throw new Error("missing fixture");
    const contracts = parseAaMaster('101,SWIGGY FUT,13,1825,.05,,session,date,1793095800,NSE:SWIGGY26OCTFUT,10,11,49008,SWIGGY,27066,-1,XX,101,None');
    expect(aaFutures(contracts, equity, Date.UTC(2026, 9, 24))[0]?.fy).toBe("NSE:SWIGGY26OCTFUT");
    expect(aaFutures(contracts, equity, Date.UTC(2026, 10, 1))).toEqual([]);
  });
  it("preserves SWIGGY recent candles when older pre-listing history returns no data", async () => {
    const c = { t: 1, o: 100, h: 110, l: 90, c: 105, v: 1000 };
    expect(await loadAaHistory(async offset => { if (offset) throw new Error("Fyers: no data"); return [c]; })).toEqual([c]);
  });
  it("does not hide expired sessions as pre-listing history gaps", async () => {
    await expect(loadAaHistory(async () => { throw new Error("Fyers token expired"); })).rejects.toThrow("token expired");
  });
});describe("Ask Analyst stock lookup robustness", () => {
  const rows = parseAaMaster(csv);
  it("finds SWIGGY by company name written as Ltd or Limited", () => {
    expect(matchAaInstruments(rows, "Swiggy Ltd")[0]?.fy).toBe("NSE:SWIGGY-EQ");
    expect(matchAaInstruments(rows, "swiggy limited")[0]?.fy).toBe("NSE:SWIGGY-EQ");
  });
  it("keeps SWIGGY candles when Fyers rejects a pre-listing range with any non-login message", async () => {
    const c = { t: 1, o: 100, h: 110, l: 90, c: 105, v: 1000 };
    expect(await loadAaHistory(async offset => { if (offset) throw new Error("Fyers: no_data"); return [c]; })).toEqual([c]);
    expect(await loadAaHistory(async offset => { if (offset) throw new Error("Fyers: Invalid input"); return [c]; })).toEqual([c]);
  });
  it("still reports an expired login even after recent candles loaded", async () => {
    const c = { t: 1, o: 100, h: 110, l: 90, c: 105, v: 1000 };
    await expect(loadAaHistory(async offset => { if (offset) throw new Error("Fyers: token expired"); return [c]; })).rejects.toThrow("expired");
  });
});
