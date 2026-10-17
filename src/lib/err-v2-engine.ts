import { ema,macd,rsiSeries,type Candle } from './indicators';
import { wilderAdx } from './adx-scan';
import { errCandleEnd } from './err-candles';
import { TF_MS,METHOD_LABELS,type ErrMethod,type RadarConfig } from './err-v2-config';
export type Direction='BULL'|'BEAR';
export type RadarStage='EARLY CLUE'|'EARLY WARNING'|'REVERSAL WATCH'|'REVERSAL DEVELOPING'|'PRICE-ACTION TRIGGERED'|'CONFIRMED'|'INVALIDATED'|'EXPIRED';
export type DetectorEvent={method:ErrMethod;direction:Direction;qualifies:boolean;available:boolean;primary:boolean;strength:number;reason:string;t:number;validUntil:number;status:'developing'|'confirmed'|'invalidated'|'expired';anchors?:{t:number;price:number;osc:number}[]};
export type RadarTransition={id:string;t:number;stage:RadarStage;score:number;provisional:boolean;note:string};
export type RadarCandidate={id:string;symbol:string;kind:string;tf:string;direction:Direction;stage:RadarStage;score:number;previousScore:number;firstSeen:number;updated:number;age:number;provisional:boolean;trigger:number;triggerTime:number|null;invalidation:number;emaPending:boolean;events:RadarTransition[];evidence:DetectorEvent[];conflicts:string[];completeness:number;mtf:number};
export type EngineCtx={c:Candle[];cfg:RadarConfig;rsi:number[];hist:number[];e20:number[];e50:number[];short:number[];atr:number[];adx:number[];pdi:number[];mdi:number[];mid:number[];sd:number[]};
const finite=(n:number|undefined):n is number=>typeof n==='number'&&Number.isFinite(n);
const round=(n:number)=>Math.round(n*100)/100;
export function radarPivots(c:Candle[],k:number){const out:{i:number;hi:boolean;p:number;known:number}[]=[];for(let i=k;i<c.length-k;i++){const z=c[i],neighbours=c.slice(i-k,i+k+1).filter((_,j)=>j!==k);if(neighbours.every(v=>v.h<z.h))out.push({i,hi:true,p:z.h,known:i+k});if(neighbours.every(v=>v.l>z.l))out.push({i,hi:false,p:z.l,known:i+k});}return out;}
export function buildRadarCtx(c:Candle[],cfg:RadarConfig):EngineCtx{
 const closes=c.map(z=>z.c),m=macd(closes,cfg.macdFast,cfg.macdSlow,cfg.macdSignal),a=wilderAdx(c,cfg.adxPeriod),atr=c.map(()=>NaN),mid=c.map(()=>NaN),sd=c.map(()=>NaN);let sum=0;
 for(let i=1;i<c.length;i++){const z=c[i],p=c[i-1],tr=Math.max(z.h-z.l,Math.abs(z.h-p.c),Math.abs(z.l-p.c));if(i<=cfg.atrPeriod)sum+=tr;if(i===cfg.atrPeriod)atr[i]=sum/cfg.atrPeriod;else if(i>cfg.atrPeriod)atr[i]=(atr[i-1]*(cfg.atrPeriod-1)+tr)/cfg.atrPeriod;}
 for(let i=cfg.bbPeriod-1;i<c.length;i++){const v=closes.slice(i-cfg.bbPeriod+1,i+1),mean=v.reduce((s,n)=>s+n,0)/v.length;mid[i]=mean;sd[i]=Math.sqrt(v.reduce((s,n)=>s+(n-mean)**2,0)/v.length);}
 return {c,cfg,rsi:rsiSeries(closes,cfg.rsiPeriod),hist:m.hist,e20:ema(closes,20),e50:ema(closes,50),short:ema(closes,cfg.shortEma),atr,adx:a.adx,pdi:a.pdi,mdi:a.mdi,mid,sd};
}
/** Every detector is independent; the current index is the only information horizon. */
export function detectRadar(x:EngineCtx,i:number,dir:Direction,context:Candle[]=[],at?:number):DetectorEvent[]{
 const {c,cfg}=x,z=c[i],p=c[i-1];if(!z||!p)return [];
 const sign=dir==='BULL'?1:-1,bull=sign===1,now=at??errCandleEnd(z.t,TF_MS[cfg.detection]),a=x.atr[i],prev=c.slice(Math.max(0,i-10),i),low=Math.min(...prev.map(v=>v.l)),high=Math.max(...prev.map(v=>v.h)),range=z.h-z.l,body=Math.abs(z.c-z.o),wick=bull?Math.min(z.o,z.c)-z.l:z.h-Math.max(z.o,z.c);
 const near=finite(a)&&(bull?z.l<=low+a*0.3:z.h>=high-a*0.3),opposing=(z.c-(c[Math.max(0,i-5)]?.c??z.c))*sign<0;
 const events:DetectorEvent[]=[];
 const add=(method:ErrMethod,available:boolean,qualifies:boolean,primary:boolean,strength:number,reason:string,anchors?:DetectorEvent['anchors'])=>{if(cfg.methods.includes(method))events.push({method,direction:dir,available,qualifies:available&&qualifies,primary,strength:qualifies?strength:0,reason,t:now,validUntil:now+cfg.expiration*TF_MS[cfg.detection],status:errCandleEnd(z.t,TF_MS[cfg.detection])>now?'developing':'confirmed',anchors});};
 for(const method of ['rsiDiv','macdDiv'] as const){const o=method==='rsiDiv'?x.rsi:x.hist,threshold=method==='rsiDiv'?cfg.rsiMagnitude:cfg.macdMagnitude*(finite(a)?a:1);let found=false,anchors:DetectorEvent['anchors'];let description='No qualifying momentum divergence';
  for(const w of cfg.windows){const start=Math.max(0,i-w),end=Math.max(start,i-2),prior=c.slice(start,end);if(!prior.length)continue;let j=start;for(let n=start;n<end;n++)if(bull?c[n].l<c[j].l:c[n].h>c[j].h)j=n;
   if(!finite(o[j])||!finite(o[i]))continue;const price=bull?z.l<=c[j].l+(finite(a)?a*0.2:0):z.h>=c[j].h-(finite(a)?a*0.2:0),diff=(o[i]-o[j])*sign;
   if(price&&diff>=threshold){found=true;anchors=[{t:c[j].t,price:bull?c[j].l:c[j].h,osc:round(o[j])},{t:z.t,price:bull?z.l:z.h,osc:round(o[i])}];description=`Developing ${METHOD_LABELS[method]} over ${w} bars; momentum difference ${round(diff)}`;break;}
   if(price&&diff>0)description=`Divergence developing but below configured magnitude (${round(diff)} < ${round(threshold)})`;
  }
  const piv=radarPivots(c.slice(0,i+1).filter(v=>errCandleEnd(v.t,TF_MS[cfg.detection])<=now),cfg.pivotK).filter(v=>v.hi!==bull),b=piv.at(-1),aa=piv.at(-2);
  let confirmed=false;if(b&&aa&&i-b.known<=cfg.windows[0]&&finite(o[b.i])&&finite(o[aa.i])&&(b.p-aa.p)*sign<0&&(o[b.i]-o[aa.i])*sign>=threshold){found=true;confirmed=true;description=`Confirmed-pivot ${METHOD_LABELS[method]}; knowable after ${cfg.pivotK} right candles`;anchors=[{t:c[aa.i].t,price:aa.p,osc:round(o[aa.i])},{t:c[b.i].t,price:b.p,osc:round(o[b.i])}];}
  add(method,finite(o[i]),found,true,confirmed?1:0.8,description,anchors);
  const divergenceEvent=events.find(e=>e.method===method);if(divergenceEvent&&found&&!confirmed)divergenceEvent.status='developing';
 }
 const rs=finite(x.rsi[i])&&finite(x.rsi[i-2]),rt=rs&&(x.rsi[i]-x.rsi[i-1])*sign>=cfg.slope&&(x.rsi[i-1]-x.rsi[i-2])*sign>=0;
 add('rsiTurn',rs,rt,false,0.55,rt?'RSI slope turns against recent pressure':'No sustained RSI slope change');
 const hs=finite(x.hist[i])&&finite(x.hist[i-2]),ht=hs&&(x.hist[i]-x.hist[i-1])*sign>0&&(x.hist[i-1]-x.hist[i-2])*sign>0&&x.hist[i-2]*sign<0;
 add('macdTurn',hs,ht,false,0.6,ht?'Opposing MACD histogram contracts for two bars':'No opposing histogram contraction');
 const failed=bull?z.l<low&&z.c>low:z.h>high&&z.c<high;
 add('failedBreak',prev.length>=5,failed,true,0.9,failed?`Failed ${bull?'breakdown':'breakout'} at ${round(bull?low:high)}`:'No failed extreme breakout');
 const swing=radarPivots(c.slice(0,i+1).filter(v=>errCandleEnd(v.t,TF_MS[cfg.detection])<=now),cfg.pivotK).filter(v=>v.hi===bull).at(-1),level=swing?.p??(bull?high:low);
 const cross=(z.c-level)*sign>0&&(p.c-level)*sign<=0,rolling=opposing&&(bull?z.l>p.l&&p.l<Math.min(...c.slice(Math.max(0,i-6),i-1).map(v=>v.l)):z.h<p.h&&p.h>Math.max(...c.slice(Math.max(0,i-6),i-1).map(v=>v.h)));
 add('structure',prev.length>=5,cross||rolling,true,cross?1:0.65,cross?`Price structure break through ${round(level)}`:rolling?`Early ${bull?'higher low':'lower high'} after opposing pressure`:'No qualifying price-structure failure');
 const di=finite(x.adx[i])&&finite(x.adx[i-2])&&finite(x.pdi[i])&&finite(x.mdi[i]),gap=(n:number)=>(x.pdi[n]-x.mdi[n])*sign;
 const exhaustion=di&&gap(i)>gap(i-2)&&((x.adx[i]<x.adx[i-2]&&gap(i-2)<0)||(gap(i)>0&&gap(i-1)<=0));
 add('adx',di,exhaustion,false,0.65,exhaustion?'DI pressure shifts against previous dominance; ADX describes strength, not direction alone':'No directional exhaustion / DI change');
 const engulf=(z.c-z.o)*sign>0&&(p.c-p.o)*sign<0&&(z.c-p.o)*sign>=0&&(z.o-p.c)*sign<=0,reject=finite(a)&&range>0&&wick/range>=0.5&&wick>=a*0.3&&near&&(bull?(z.c-z.l)/range>=0.6:(z.c-z.l)/range<=0.4);
 add('candle',finite(a),reject||engulf,true,0.8,reject?'ATR-normalized rejection wick near an extreme':engulf?'Opposing candle engulfed':'No qualifying candle rejection');
 const volumes=c.slice(Math.max(0,i-cfg.volPeriod),i).map(v=>v.v).filter(v=>v>0),mean=volumes.length?volumes.reduce((s,v)=>s+v,0)/volumes.length:0,rv=mean?z.v/mean:0;
 const volume=mean>0&&z.v>0&&rv>=cfg.relativeVolume&&near&&(failed||reject||(z.c-z.o)*sign>0);
 add('volume',mean>0&&z.v>0,volume,true,0.75,mean===0?'Volume detector unavailable':volume?`Relative volume ${round(rv)} near an extreme with directional rejection`:`No directional volume anomaly (relative ${round(rv)})`);
 const extension=finite(a)&&finite(x.e20[i])&&a>0&&(x.e20[i]-z.c)*sign/a>=cfg.atrExtension;
 add('atr',finite(a)&&finite(x.e20[i]),extension,false,0.25,extension?`Price extended ${round(Math.abs(z.c-x.e20[i])/a)} ATR from EMA 20; not reversal confirmation`:'No opposing ATR extension');
 const bb=finite(x.sd[i])&&x.sd[i]>0,pct=bb?(z.c-(x.mid[i]-2*x.sd[i]))/(4*x.sd[i]):NaN,bband=bb&&(bull?pct<0.1:pct>0.9);
 add('bb',bb,bband,false,0.25,bband?`Bollinger %B ${round(pct)} at opposing band; extension only`:'No Bollinger extreme');
 const es=finite(x.short[i])&&finite(x.short[i-1]),ec=es&&(z.c-x.short[i])*sign>0&&(p.c-x.short[i-1])*sign<=0;
 add('shortEma',es,ec,true,0.7,ec?`Price reclaims EMA ${cfg.shortEma} independently of EMA 20/50 crossover`:'No short EMA reclaim');
 const hc=context.filter(v=>errCandleEnd(v.t,TF_MS[cfg.context])<=now),he=hc.length>=20?ema(hc.map(v=>v.c),20):[],last=hc.at(-1),hv=he.at(-1),alignment=!!last&&finite(hv)&&(last.c-hv)*sign>0;
 add('mtf',!!last&&finite(hv),alignment,false,0.6,!last||!finite(hv)?'Higher timeframe unavailable':alignment?'Higher timeframe supports direction':'Higher timeframe conflicts with direction');
 add('elliott',false,false,false,0,'Elliott context not connected to Radar V2; no wave signal invented');
 return events;
}
export function radarEligible(events:DetectorEvent[],cfg:RadarConfig):boolean{
 const active=events.filter(e=>e.qualifies&&e.method!=='mtf'&&e.method!=='elliott'),primary=active.some(e=>e.primary);
 const rule=cfg.sensitivity==='Ultra-Early'?'any':cfg.sensitivity==='Balanced'?'primary-or-combination':cfg.sensitivity==='Selective'?'primary-and-confirmation':cfg.customEligibility;
 return rule==='any'?active.length>0:rule==='primary-or-combination'?primary||active.length>=cfg.weakEvents:primary&&active.length>=1+cfg.selectiveConfirm;
}
export function radarScore(events:DetectorEvent[]){const available=events.filter(e=>e.available);return available.length?Math.round(100*available.reduce((s,e)=>s+e.strength,0)/available.length):0;}
export function visibleRadarCandidates(c:RadarCandidate[],cfg:RadarConfig){return c.filter(v=>cfg.showAll||v.score>=cfg.minScore);}
export function progressRadar(candidate:RadarCandidate,z:Candle,events:DetectorEvent[],cfg:RadarConfig,t:number,age:number,provisional:boolean):RadarCandidate{
 const sign=candidate.direction==='BULL'?1:-1,score=radarScore(events),active=events.filter(e=>e.qualifies),dead=['INVALIDATED','EXPIRED'].includes(candidate.stage);
 let stage=candidate.stage,triggerTime=candidate.triggerTime;
 if(!dead){if((z.c-candidate.invalidation)*sign<0)stage='INVALIDATED';else if(age>=cfg.expiration)stage='EXPIRED';else{
  const breakLevel=(z.c-candidate.trigger)*sign>0;
  if(!provisional&&t>candidate.firstSeen&&breakLevel){triggerTime??=t;stage=triggerTime<t&&active.length>=cfg.confirmedEvidence&&active.some(e=>e.primary)&&!events.some(e=>e.method==='mtf'&&e.available&&!e.qualifies)?'CONFIRMED':'PRICE-ACTION TRIGGERED';}
  else if(triggerTime!==null&&!breakLevel)stage='REVERSAL WATCH';
  else stage=active.length>=cfg.developEvidence?'REVERSAL DEVELOPING':active.length>=cfg.watchEvidence?'REVERSAL WATCH':active.some(e=>e.primary)?'EARLY WARNING':'EARLY CLUE';
 }}
 if(provisional&&stage==='CONFIRMED')stage='REVERSAL DEVELOPING';
 const transition:RadarTransition={id:`${candidate.id}|${t}|${stage}|${provisional}`,t,stage,score,provisional,note:stage==='INVALIDATED'?`Close breached frozen ${candidate.invalidation}`:stage==='EXPIRED'?`Reached ${cfg.expiration}-bar lifetime`:stage==='PRICE-ACTION TRIGGERED'?`Completed close through frozen ${candidate.trigger}`:stage==='CONFIRMED'?'Local trigger follow-through plus configured evidence; not guaranteed higher-timeframe reversal':active.map(e=>e.reason).join(' | ')||'Evidence weakened'};
 return {...candidate,stage,score,previousScore:candidate.score,updated:t,age,provisional,triggerTime,evidence:events.map(e=>({...e,status:stage==='INVALIDATED'?'invalidated':stage==='EXPIRED'?'expired':e.status})),conflicts:events.filter(e=>e.available&&!e.qualifies&&e.method==='mtf').map(e=>e.reason),completeness:events.length?Math.round(events.filter(e=>e.available).length/events.length*100):0,mtf:events.find(e=>e.method==='mtf')?.qualifies?1:0,events:stage!==candidate.stage||provisional!==candidate.provisional?[...candidate.events,transition]:candidate.events};
}
export function runRadarEngine(symbol:string,kind:string,c:Candle[],context:Candle[],cfg:RadarConfig,now:number):{candidates:RadarCandidate[];detectors:Record<string,number>;lastEvidence:DetectorEvent[];indicators:{t:number;rsi:number|null;hist:number|null}[]} {
 const x=buildRadarCtx(c,cfg),candidates:RadarCandidate[]=[],detectors:Record<string,number>={},lastEvidence:DetectorEvent[]=[];
 const signature=Array.from(JSON.stringify({...cfg,showAll:undefined,minScore:undefined})).reduce((h,ch)=>Math.imul(h^ch.charCodeAt(0),16777619)>>>0,2166136261).toString(36);
 for(const dir of ['BULL','BEAR'] as const){let current:RadarCandidate|null=null,birth=0;
  for(let i=cfg.minHistory-1;i<c.length;i++){const z=c[i],end=errCandleEnd(z.t,TF_MS[cfg.detection]),provisional=end>now,t=Math.min(end,now),events=detectRadar(x,i,dir,context,t);
   if(i===c.length-1)lastEvidence.push(...events);
   if(current&&['INVALIDATED','EXPIRED'].includes(current.stage)){candidates.push(current);current=null;}
   if(!current&&radarEligible(events,cfg)){birth=i;const prior=c.slice(Math.max(0,i-10),i+1),bull=dir==='BULL',piv=radarPivots(c.slice(0,i+1).filter(v=>errCandleEnd(v.t,TF_MS[cfg.detection])<=t),cfg.pivotK).filter(p=>p.hi===bull&&(bull?p.p>=z.c:p.p<=z.c)).at(-1),trigger=piv?.p??(bull?Math.max(...prior.map(v=>v.h)):Math.min(...prior.map(v=>v.l))),invalid=bull?Math.min(...prior.map(v=>v.l)):Math.max(...prior.map(v=>v.h));
    current={id:`v2|${signature}|${symbol}|${kind}|${cfg.detection}|${dir}|${provisional?z.t:t}|${provisional?'live':'closed'}`,symbol,kind,tf:cfg.detection,direction:dir,stage:'EARLY CLUE',score:0,previousScore:0,firstSeen:t,updated:t,age:0,provisional,trigger:round(trigger),triggerTime:null,invalidation:round(invalid),emaPending:finite(x.e20[i])&&finite(x.e50[i])?(bull?x.e20[i]<=x.e50[i]:x.e20[i]>=x.e50[i]):true,events:[],evidence:[],conflicts:[],completeness:0,mtf:0};
   }
   if(current){current=progressRadar(current,z,events,cfg,t,i-birth,provisional);if(current.events.length===0)current.events=[{id:`${current.id}|initial`,t,stage:current.stage,score:current.score,provisional,note:events.filter(e=>e.qualifies).map(e=>e.reason).join(' | ')}];}
  }if(current)candidates.push(current);
 }
 for(const e of lastEvidence)if(e.qualifies)detectors[e.method]=(detectors[e.method]??0)+1;
 return {candidates,detectors,lastEvidence,indicators:c.map((z,i)=>({t:z.t,rsi:finite(x.rsi[i])?round(x.rsi[i]):null,hist:finite(x.hist[i])?round(x.hist[i]):null})).slice(-80)};
}
