import type { Candle } from './indicators';
import type { RadarConfig } from './err-v2-config';
import { TF_MS } from './err-v2-config';
import { errCandleEnd } from './err-candles';
import { runRadarEngine } from './err-v2-engine';
export type RadarReplay={signals:number;completedOutcomes:number;positive:number;meanReturn:number|null;horizon:number;costPct:number};
/** Descriptive historical outcomes only. Discovery at each bar uses its causal information horizon. */
export function replayRadar(c:Candle[],context:Candle[],cfg:RadarConfig,now:number,horizon=10,costPct=0.1):RadarReplay{
 const closed=c.filter(z=>errCandleEnd(z.t,TF_MS[cfg.detection])<=now),out=runRadarEngine('REPLAY','Historical',closed,context,{...cfg,processing:'closed'},now),returns:number[]=[];
 for(const candidate of out.candidates){const i=closed.findIndex(z=>errCandleEnd(z.t,TF_MS[cfg.detection])===candidate.firstSeen),entry=closed[i],exit=closed[i+horizon];if(i<0||!entry||!exit)continue;returns.push((exit.c-entry.c)/entry.c*100*(candidate.direction==='BULL'?1:-1)-costPct);}
 return {signals:out.candidates.length,completedOutcomes:returns.length,positive:returns.filter(r=>r>0).length,meanReturn:returns.length?Math.round(returns.reduce((s,r)=>s+r,0)/returns.length*100)/100:null,horizon,costPct};
}
