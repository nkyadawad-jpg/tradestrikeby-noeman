import { describe, expect, it } from 'vitest';
import { elliottStudyPoints, elliottStudyTargets } from './elliott-study';
describe('Elliott educational examples', () => {
  it('mirrors the complete cycle without changing wave labels', () => {
    const up=elliottStudyPoints(true), down=elliottStudyPoints(false);
    expect(up.map(p=>p.label)).toEqual(['0','1','2','3','4','5','A','B','C']);
    up.forEach((p,i)=>expect(p.price+(down[i]?.price ?? 0)).toBe(300));
  });
  it('projects Wave 3 from the Wave 2 end, not Wave 1 end', () => {
    expect(elliottStudyTargets(100,140,120,true,'wave3').levels[1]?.price).toBeCloseTo(184.72);
    expect(elliottStudyTargets(200,160,180,false,'wave3').levels[1]?.price).toBeCloseTo(115.28);
  });
  it('projects Wave 5 using Wave 1 length and C using Wave A length', () => {
    expect(elliottStudyTargets(100,140,160,true,'wave5').levels[1]?.price).toBe(200);
    expect(elliottStudyTargets(200,170,185,false,'waveC').levels[0]?.price).toBe(155);
  });
  it('rejects missing, nonpositive, reversed and invalid impulse anchors', () => {
    for (const args of [[0,140,120],[100,90,110],[100,140,99],[100,140,140],[NaN,140,120]]) {
      const [a,b,c]=args; if(a===undefined||b===undefined||c===undefined)continue;
      expect(elliottStudyTargets(a,b,c,true,'wave3').error).toBeTruthy();
    }
    expect(elliottStudyTargets(100,140,135,true,'wave5').error).toBeTruthy();
    expect(elliottStudyTargets(200,170,165,false,'waveC').error).toBeTruthy();
  });
  it('preserves impossible negative projections so they can be explicitly rejected', () => {
    expect(elliottStudyTargets(100,50,60,false,'wave3').levels[2]?.price).toBeLessThan(0);
  });
});