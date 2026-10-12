import type { Candle } from './indicators';

export type HhhlConfig = { pivot: number; tolerance: number; maxAge: number; primaryRR: 4 | 5; secondRR: number; confirmation: 'rejection' | 'engulfing' | 'breakout' | 'any'; requireVolume: boolean; volumeMult: number; strike: 'ATM' | 'ITM1' | 'ITM2'; maxSpread: number; minVolume: number; minOI: number; maxPremium: number; minDte: number };
export const HHHL_DEFAULT: HhhlConfig = { pivot: 3, tolerance: 1, maxAge: 30, primaryRR: 4, secondRR: 6, confirmation: 'any', requireVolume: false, volumeMult: 1.5, strike: 'ATM', maxSpread: 3, minVolume: 100, minOI: 100, maxPremium: 10000, minDte: 2 };
export type Pivot = { i: number; t: number; p: number; kind: 'H' | 'L'; confirmedAt: number };
export type HhhlStage = 'WAITING FOR 61.8% RETRACEMENT' | '61.8% ZONE REACHED' | 'WAITING FOR BULLISH CONFIRMATION' | 'ENTRY CONFIRMED' | 'SETUP INVALIDATED' | 'SETUP EXPIRED';
export type HhhlSetup = { id: string; symbol: string; tf: '15' | '60'; structure: string; stage: HhhlStage; entryType: 'FIRST ENTRY' | 'SECOND ENTRY — CONTINUATION'; pivots: Pivot[]; low: Pivot; high: Pivot; fib: { ratio: number; price: number }[]; zone: [number, number]; distance: number; trigger: number; invalidation: number; current: number; updatedAt: number; detectedAt: number; touchAt: number | null; confirmedAt: number | null; score: number; components: { label: string; value: number; max: number; reason: string }[]; checks: { label: string; pass: boolean; reason: string }[]; candles: Candle[]; config: HhhlConfig };

/** A pivot is visible only after k right-hand completed candles; strict extrema reject flat plateaus. */
export function hhhlPivots(c: Candle[], k: number): Pivot[] {
  const points: Pivot[] = [];
  for (let i = k; i + k < c.length; i++) {
    const bar = c[i], confirm = c[i + k]; if (!bar || !confirm) continue;
    const neighbors = c.slice(i - k, i + k + 1).filter((_, j) => j !== k);
    const hi = neighbors.every(x => bar.h > x.h), lo = neighbors.every(x => bar.l < x.l);
    if (hi === lo) continue;
    const p: Pivot = { i, t: bar.t, p: hi ? bar.h : bar.l, kind: hi ? 'H' : 'L', confirmedAt: confirm.t };
    const prev = points[points.length - 1];
    if (prev?.kind === p.kind) { if ((hi && p.p > prev.p) || (lo && p.p < prev.p)) points[points.length - 1] = p; }
    else points.push(p);
  }
  return points;
}
export function hhhlFib(low: number, high: number) { return [.236, .382, .5, .618, .786, 1].map(ratio => ({ ratio, price: high - ratio * (high - low) })); }

export function scanHhhl(symbol: string, tf: '15' | '60', input: Candle[], cfg = HHHL_DEFAULT): HhhlSetup[] {
  const c = input.filter(b => [b.t,b.o,b.h,b.l,b.c,b.v].every(Number.isFinite) && b.l > 0 && b.h >= Math.max(b.o,b.c) && b.l <= Math.min(b.o,b.c)).sort((a,b) => a.t-b.t);
  if (c.length !== input.length || c.some((b,i) => i > 0 && b.t === c[i-1]?.t)) return [];
  const last = c[c.length-1]; if (!last || c.length < cfg.pivot * 4 + 10) return [];
  const pivots = hhhlPivots(c,cfg.pivot), out: HhhlSetup[] = [];
  for (let j = 3; j < pivots.length; j++) {
    const a=pivots[j-3], b=pivots[j-2], low=pivots[j-1], high=pivots[j];
    if (!a || !b || !low || !high || a.kind!=='L' || b.kind!=='H' || low.kind!=='L' || high.kind!=='H' || low.p<=a.p || high.p<=b.p || high.p<=low.p) continue;
    const range=high.p-low.p, fib=hhhlFib(low.p,high.p), level=high.p-.618*range, zone: [number,number]=[level-range*cfg.tolerance/100,level+range*cfg.tolerance/100];
    const after=c.slice(high.i+1), broken=after.some(x=>x.l<=low.p);
    const touch=after.find(x=>x.l<=zone[1] && x.h>=zone[0]);
    const checksAt=(i:number) => {
      const x=c[i], prev=c[i-1]; if(!x || !prev) return { rejection:false, engulfing:false, breakout:false, volume:false, volumeRatio:null as number|null };
      const body=Math.abs(x.c-x.o), avg=c.slice(Math.max(0,i-20),i).reduce((s,z)=>s+z.v,0)/Math.min(i,20);
      return { rejection:x.c>x.o && Math.min(x.o,x.c)-x.l>=body && x.c>=zone[0], engulfing:x.c>x.o && prev.c<prev.o && x.o<=prev.c && x.c>=prev.o, breakout:x.c>prev.h && x.c>x.o, volume:avg>0 && x.v>=avg*cfg.volumeMult, volumeRatio:avg>0?x.v/avg:null };
    };
    let confirmed:Candle|undefined;
    if(touch) for(let i=Math.max(high.i+cfg.pivot+1,c.findIndex(x=>x.t===touch.t));i<c.length;i++) {
      if(i-high.i>cfg.maxAge) break;
      if(c.slice(high.i+1,i+1).some(x=>x.l<=low.p)) break;
      const q=checksAt(i), price=cfg.confirmation==='any' ? q.rejection||q.engulfing||q.breakout : q[cfg.confirmation];
      if(price && (!cfg.requireVolume || q.volume)) { confirmed=c[i]; break; }
    }
    const previous=out.filter(x=>x.confirmedAt!=null && x.confirmedAt<low.t);
    const prior=previous[previous.length-1];
    const second=!!prior && high.p>prior.high.p && low.p>prior.low.p && !c.filter(x=>x.t>=prior.high.t && x.t<=high.confirmedAt).some(x=>x.l<=prior.low.p);
    const age=c.length-1-high.i;
    const stage:HhhlStage=broken?'SETUP INVALIDATED':!confirmed && age>cfg.maxAge?'SETUP EXPIRED':confirmed?'ENTRY CONFIRMED':!touch?'WAITING FOR 61.8% RETRACEMENT':touch.t===last.t?'61.8% ZONE REACHED':'WAITING FOR BULLISH CONFIRMATION';
    const q=checksAt(confirmed ? c.findIndex(x=>x.t===confirmed.t) : c.length-1);
    const checks=[{label:'Bullish rejection',pass:q.rejection,reason:'Bullish candle with lower wick at least the body size.'},{label:'Bullish engulfing',pass:q.engulfing,reason:'Body engulfs the previous bearish body.'},{label:'Local breakout',pass:q.breakout,reason:'Bullish close above the previous completed candle high.'},{label:'Volume expansion',pass:q.volume,reason:q.volumeRatio==null?'Reliable volume unavailable':`${q.volumeRatio.toFixed(2)}× rolling mean; ${cfg.requireVolume?'required':'optional'}.`},{label:'Structure intact',pass:!broken,reason:`No post-impulse low at or below ${low.p.toFixed(2)}.`}];
    const components=[{label:'HH + HL structure',value:broken?0:25,max:25,reason:'Four alternating confirmed pivots; higher high and higher low.'},{label:'Impulse clarity',value:20,max:20,reason:`Confirmed low→high range ${range.toFixed(2)}.`},{label:'61.8% precision',value:touch?20:0,max:20,reason:touch?'Retracement crossed the configured zone.':'Zone not touched.'},{label:'Fresh confirmation',value:confirmed?20:0,max:20,reason:confirmed?'Configured completed-candle rule passed.':'No qualified confirmation.'},{label:'Volume',value:q.volume?5:0,max:5,reason:q.volumeRatio==null?'Unavailable; no points.':'Rolling volume expansion.'},{label:'Option liquidity + risk',value:0,max:10,reason:'Awaiting independently checked option contract.'}];
    out.push({id:`${symbol}:${tf}:${low.t}:${high.t}`,symbol,tf,structure:broken?'Structure Invalidated':last.c<zone[0]?'Structure Weakening':confirmed?'HH:HL Confirmed':'HH:HL Developing',stage,entryType:second?'SECOND ENTRY — CONTINUATION':'FIRST ENTRY',pivots:[a,b,low,high],low,high,fib,zone,distance:Math.max(zone[0]-last.c,0,last.c-zone[1])/range*100,trigger:confirmed?.h??c.find(x=>x.t===touch?.t)?.h??high.p,invalidation:low.p,current:last.c,updatedAt:last.t,detectedAt:high.confirmedAt,touchAt:touch?.t??null,confirmedAt:confirmed?.t??null,score:components.reduce((s,x)=>s+x.value,0),components,checks,candles:c.slice(Math.max(0,a.i-5)),config:{...cfg}});
  }
  return out.slice(-8);
}
export type PremiumPlan = { entry: number; stop: number; target: number; risk: number; rr: number; candleAt: number; method: string };
export function hhhlPremiumPlan(c:Candle[], since:number, rr:number):PremiumPlan|null {
  const eligible=c.filter(x=>x.t>=since), last=eligible[eligible.length-1];
  if(!last || eligible.length<2 || eligible.some(x=>![x.o,x.h,x.l,x.c].every(Number.isFinite))) return null;
  const entry=last.h, stop=Math.min(...eligible.slice(-10).map(x=>x.l));
  if(stop<=0 || entry<=stop || (entry-stop)/entry>.5 || rr<1) return null;
  return {entry,stop,target:entry+rr*(entry-stop),risk:entry-stop,rr,candleAt:last.t,method:'Conditional premium breakout above latest completed option high; stop at minimum of up to 10 completed option lows since underlying zone touch. Target = entry + RR × premium risk. No underlying-to-option conversion.'};
}
/** Walk-forward underlying proxy only. Each decision reruns pivots on the historical prefix. */
export function validateHhhl(c:Candle[],tf:'15'|'60',cfg:HhhlConfig) {
  const seen=new Set<string>(); const trades:{id:string;type:string;at:number;entry:number;stop:number;target:number;exit:number|null;outcome:string;realizedR:number|null}[]=[];
  for(let i=40;i<c.length-1;i++) for(const s of scanHhhl('HISTORY',tf,c.slice(0,i+1),cfg)) {
    if(s.stage!=='ENTRY CONFIRMED'||s.confirmedAt!==c[i]?.t||seen.has(s.id))continue;
    seen.add(s.id); const next=c[i+1]; if(!next)continue; const entry=next.o,stop=s.invalidation,rr=s.entryType==='FIRST ENTRY'?cfg.primaryRR:cfg.secondRR;
    if(entry<=stop)continue; const target=entry+rr*(entry-stop); let exit:number|null=null,outcome='Open';
    for(const x of c.slice(i+1)){if(x.l<=stop){exit=Math.min(x.o,stop);outcome='Stop';break;}if(x.h>=target){exit=target;outcome='Target';break;}}
    trades.push({id:s.id,type:s.entryType,at:next.t,entry,stop,target,exit,outcome,realizedR:exit==null?null:(exit-entry)/(entry-stop)});
  }
  const closed=trades.filter(x=>x.realizedR!=null);let equity=0,peak=0,drawdown=0;
  for(const t of closed){equity+=t.realizedR??0;peak=Math.max(peak,equity);drawdown=Math.max(drawdown,peak-equity);}
  return {trades,sample:closed.length,winRate:closed.length?closed.filter(x=>(x.realizedR??0)>0).length/closed.length*100:null,expectancy:closed.length?equity/closed.length:null,maxDrawdownR:drawdown,config:{...cfg},note:'Underlying-only proxy, next-bar open entry, stop-first when both levels touch; gap losses included. Option execution, fees, slippage and option win rate unavailable without historical contract data.'};
}
