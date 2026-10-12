import {describe,it,expect} from 'vitest';
import {HHHL_DEFAULT,hhhlFib,hhhlPivots,hhhlPremiumPlan,scanHhhl,validateHhhl} from './hhhl-scan';
import type {Candle} from './indicators';
const bars=(prices:number[]):Candle[]=>prices.map((p,i)=>({t:100000+i*3600000,o:p-.3,h:p+1,l:p-1,c:p,v:100}));
describe('HHHL completed-candle engine',()=>{
 it('anchors 61.8 percent to the confirmed impulse',()=>expect(hhhlFib(100,160).find(x=>x.ratio===.618)?.price).toBeCloseTo(122.92));
 it('does not expose pivots before right-hand confirmation',()=>{const c=bars([10,11,15,12,11]);expect(hhhlPivots(c.slice(0,4),2)).toHaveLength(0);expect(hhhlPivots(c,2)[0]?.confirmedAt).toBe(c[4]?.t);});
 it('rejects flat plateaus and insufficient structure',()=>{expect(hhhlPivots(bars(Array(30).fill(100)),2)).toHaveLength(0);expect(scanHhhl('X','60',bars(Array(60).fill(100)))).toHaveLength(0);});
 it('uses actual option premium risk, not underlying conversion',()=>{const c=bars([20,22,25]);const p=hhhlPremiumPlan(c,100000,6);expect(p?.entry).toBe(26);expect(p?.stop).toBe(19);expect(p?.target).toBe(68);expect(hhhlPremiumPlan([],0,4)).toBeNull();});
 it('rejects malformed candles',()=>expect(scanHhhl('X','60',[...bars(Array(60).fill(100)),{t:1,o:2,h:1,l:4,c:2,v:3}])).toEqual([]));
 it('has no fabricated statistical metrics without trades',()=>{const result=validateHhhl(bars(Array(60).fill(100)),'15',HHHL_DEFAULT);expect(result.winRate).toBeNull();expect(result.expectancy).toBeNull();});
});
