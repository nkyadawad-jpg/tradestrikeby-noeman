import type { Candle } from './indicators';
import { errCandleEnd } from './err-candles';
import { TF_MS, type RadarTf } from './err-v2-config';
const DAY=86400000,IST=19800000,OPEN=33300000,CLOSE=55800000;
/** Session-anchored 09:15 IST four-hour buckets, including the final shorter session bucket. */
export function radarAggregate(c:Candle[],tf:'4H'|'Weekly'):Candle[]{
 const out:Candle[]=[];let lastKey:number|undefined;
 for(const z of c){const local=new Date(z.t+IST),mid=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate())-IST;
  const key=tf==='4H'?mid+OPEN+Math.max(0,Math.floor((z.t-mid-OPEN)/TF_MS['4H']))*TF_MS['4H']:mid-((local.getUTCDay()+6)%7)*DAY;
  const prev=out.at(-1);if(key!==lastKey||!prev){out.push({...z,t:key});lastKey=key;}else{prev.h=Math.max(prev.h,z.h);prev.l=Math.min(prev.l,z.l);prev.c=z.c;prev.v+=z.v;}
 }return out;
}
/** Expected completed bar end on the last weekday session; exchange holidays are not inferred. */
export function radarExpectedEnd(now:number,tf:RadarTf):number{
 const d=new Date(now+IST);let mid=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())-IST;
 if(tf==='Weekly'){let friday=mid-((d.getUTCDay()+2)%7)*DAY+CLOSE;if(friday>now)friday-=7*DAY;return friday;}
 if(now<mid+OPEN+(tf==='Daily'?CLOSE-OPEN:Math.min(TF_MS[tf],CLOSE-OPEN)))mid-=DAY;
 while([0,6].includes(new Date(mid+IST).getUTCDay()))mid-=DAY;
 if(tf==='Daily'||now>=mid+CLOSE)return mid+CLOSE;
 return mid+OPEN+Math.floor((now-mid-OPEN)/TF_MS[tf])*TF_MS[tf];
}
export type DataCheck={candles:Candle[];issues:string[];stale:boolean;insufficient:boolean;duplicates:number;missing:number;invalid:number;provisional:boolean};
export function validateRadarData(raw:Candle[],tf:RadarTf,now:number,minHistory:number,processing:'closed'|'developing'):DataCheck{
 const issues:string[]=[],seen=new Set<number>();let duplicates=0,invalid=0,missing=0;
 const clean=raw.filter(c=>{if(![c.t,c.o,c.h,c.l,c.c].every(Number.isFinite)||c.t>now||c.c<=0||c.l<=0||c.h<Math.max(c.o,c.c)||c.l>Math.min(c.o,c.c)||c.h<c.l){invalid++;return false;}if(seen.has(c.t)){duplicates++;return false;}seen.add(c.t);return true;}).map(c=>({...c,v:Number.isFinite(c.v)&&c.v>0?c.v:0}));
 if(clean.some((c,i)=>i>0&&c.t<clean[i-1].t))issues.push('Out-of-order candles sorted');clean.sort((a,b)=>a.t-b.t);
 if(tf!=='Daily'&&tf!=='Weekly')for(let i=1;i<clean.length;i++){const a=clean[i-1],b=clean[i];if(Math.floor((a.t+IST)/DAY)===Math.floor((b.t+IST)/DAY)&&b.t-a.t>TF_MS[tf]*1.5)missing+=Math.max(0,Math.round((b.t-a.t)/TF_MS[tf])-1);}
 const candles=clean.filter(c=>processing==='developing'||errCandleEnd(c.t,TF_MS[tf])<=now),last=candles.at(-1),completed=clean.filter(c=>errCandleEnd(c.t,TF_MS[tf])<=now).at(-1);
 const stale=!completed||errCandleEnd(completed.t,TF_MS[tf])<radarExpectedEnd(now,tf)-Math.min(TF_MS[tf]/2,1800000);
 if(duplicates)issues.push(`${duplicates} duplicate candles removed`);if(invalid)issues.push(`${invalid} invalid OHLC / timestamps removed`);if(missing)issues.push(`${missing} intraday bars missing`);
 if(stale)issues.push('Stale or missing completed candles (weekday-session check; holidays may require review)');
 const insufficient=candles.length<minHistory;if(insufficient)issues.push(`Insufficient historical candles: ${candles.length}/${minHistory}`);
 if(!candles.some(c=>c.v>0))issues.push('Volume detector unavailable');
 return {candles,issues,stale,insufficient,duplicates,missing,invalid,provisional:!!last&&errCandleEnd(last.t,TF_MS[tf])>now};
}
