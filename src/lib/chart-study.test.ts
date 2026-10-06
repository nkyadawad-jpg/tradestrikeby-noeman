import { describe, expect, it } from 'vitest';
import { STUDY_PATTERNS, fibonacciLevels, fibonacciExtensions, riskReward } from './chart-study';
describe('educational study examples',()=>{
  it('has unique IDs and valid directional levels',()=>{
    expect(new Set(STUDY_PATTERNS.map(p=>p.id)).size).toBe(26);
    for(const p of STUDY_PATTERNS){
      expect(p.stop).toBeGreaterThan(0);expect(p.target).toBeGreaterThan(0);
      if(p.direction==='bull'){expect(p.stop).toBeLessThan(p.entry);expect(p.target).toBeGreaterThan(p.entry);}
      else {expect(p.stop).toBeGreaterThan(p.entry);expect(p.target).toBeLessThan(p.entry);}
      expect(Number.isFinite(riskReward(p))).toBe(true);
      for(const m of p.marks)expect(p.points[m.index]).toBeDefined();
    }
  });
  it('uses high-back-to-low bullish retracements and low-back-to-high bearish retracements',()=>{
    const up=fibonacciLevels(100,160,true),down=fibonacciLevels(100,160,false);
    expect(up.find(l=>l.ratio===.5)?.price).toBe(130);
    expect(up[0]?.price).toBe(160);expect(down[0]?.price).toBe(100);
    expect(up.find(l=>l.ratio===.618)?.price).toBeCloseTo(122.92);
    expect(down.find(l=>l.ratio===.618)?.price).toBeCloseTo(137.08);
  });
  it('projects signed A–B distance from C',()=>{
    expect(fibonacciExtensions(100,160,130)[0]?.price).toBe(190);
    expect(fibonacciExtensions(160,100,130)[0]?.price).toBe(70);
    expect(fibonacciExtensions(100,160,130)[2]?.price).toBeCloseTo(227.08);
  });
});