import type { HhhlRow } from '@/lib/hhhl.functions';
export function HhhlChart({row,option=false}:{row:HhhlRow;option?:boolean}) {
 const candles=option?row.option?.candles??[]:row.candles;if(!candles.length)return <p>No completed option candles available.</p>;
 const bars=candles.slice(-100),levels=option?(row.plan?[{label:'ENTRY — CONDITIONAL',price:row.plan.entry},{label:'INVALIDATION / STOP',price:row.plan.stop},{label:'TARGET — PROJECTION',price:row.plan.target}]:[]):row.fib.map(x=>({label:`${(x.ratio*100).toFixed(1)}%${x.ratio===1?' INVALIDATION':''}`,price:x.price}));
 const hi=Math.max(...bars.map(x=>x.h),...levels.map(x=>x.price)),lo=Math.min(...bars.map(x=>x.l),...levels.map(x=>x.price)),range=hi-lo||1;
 const y=(p:number)=>30+(hi+range*.08-p)/(range*1.16)*300,x=(i:number)=>15+i*680/bars.length;
 const idx=(t:number)=>bars.findIndex(c=>c.t===t);
 return <div className="min-w-0"><p className="mb-2 text-xs text-muted-foreground">{option?row.option?.symbol:row.symbol} · {row.tf==='60'?'1H':'15M'} · completed candles · {new Date(row.updatedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p><svg viewBox="0 0 920 370" className="w-full bg-panel" role="img" aria-label={option?'Option premium risk chart':'HH HL candlestick and Fibonacci chart'}>
 {!option&&<rect x="15" width="680" y={y(row.zone[1])} height={Math.max(2,y(row.zone[0])-y(row.zone[1]))} fill="var(--gold)" opacity="0.18"/>}
 {levels.map(l=><g key={l.label}><line x1="15" x2="710" y1={y(l.price)} y2={y(l.price)} stroke={l.label.includes('TARGET')?'var(--bull)':l.label.includes('INVALIDATION')?'var(--bear)':'var(--gold)'} strokeDasharray="5 4"/><text x="720" y={y(l.price)+4} fontSize="11" fill="var(--foreground)">{l.label} {l.price.toFixed(2)}</text></g>)}
 {bars.map((c,i)=><g key={c.t} stroke={c.c>=c.o?'var(--bull)':'var(--bear)'} fill={c.c>=c.o?'var(--bull)':'var(--bear)'}><line x1={x(i)} x2={x(i)} y1={y(c.h)} y2={y(c.l)}/><rect x={x(i)-2} y={y(Math.max(c.o,c.c))} width="4" height={Math.max(1,Math.abs(y(c.o)-y(c.c)))}/></g>)}
 {!option&&<><polyline points={row.pivots.filter(p=>idx(p.t)>=0).map(p=>`${x(idx(p.t))},${y(p.p)}`).join(' ')} fill="none" stroke="var(--gold)" strokeWidth="2"/>{row.pivots.map((p,i)=>idx(p.t)>=0?<g key={p.t}><circle cx={x(idx(p.t))} cy={y(p.p)} r="4" fill="var(--gold)"/><text x={x(idx(p.t))} y={y(p.p)+(p.kind==='H'?-12:18)} fontSize="12" fill="var(--foreground)">{i<2?p.kind:p.kind==='H'?'HH':'HL'} {p.p.toFixed(2)}</text></g>:null)}{row.confirmedAt&&idx(row.confirmedAt)>=0&&<text x={x(idx(row.confirmedAt))} y="355" fontSize="11" fill="var(--bull)">{row.entryType}</text>}</>}
 </svg></div>;
}
