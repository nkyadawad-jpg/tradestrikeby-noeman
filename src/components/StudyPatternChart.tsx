import { useId } from 'react';
import type { StudyPattern, StudyPoint } from '@/lib/chart-study';
export type ChartStage = 'formation' | 'confirmation' | 'scenario';
export function StudyPatternChart({pattern:p, compact=false, stage='scenario'}:{pattern:StudyPattern;compact?:boolean;stage?:ChartStage}) {
  const uid=useId().replace(/:/g,'');
  const values=[...p.points.map(a=>a[1]),p.entry,p.stop,p.target];
  const min=Math.min(...values)-8, max=Math.max(...values)+8;
  const x=(v:number)=>40+v*5.9, y=(v:number)=>290-(v-min)/(max-min)*245;
  const pos=([a,b]:StudyPoint)=>`${x(a)},${y(b)}`;
  const points=p.points.map(pos).join(' ');
  const last=p.points[p.points.length-1];
  if(!last) return null;
  const sign=p.direction==='bull'?1:-1;
  const projection:StudyPoint[]=[[last[0],last[1]],[80,p.entry+sign*5],[84,p.entry],[94,p.target]];
  const levels=[{value:p.target,name:'TARGET',role:'bull'},{value:p.entry,name:'ENTRY',role:'gold'},{value:p.stop,name:'STOP LOSS',role:'bear'}];
  const title=`${p.name}: hypothetical entry ₹${p.entry}, stop loss ₹${p.stop}, target ₹${p.target}`;
  return <svg viewBox={compact?'25 20 590 300':'0 0 760 410'} role="img" aria-label={title} className={`study-chart !h-auto !w-full overflow-visible ${compact?'':'min-w-[600px]'}`}>
    <title>{title}</title>
    <defs><clipPath id={uid}><rect x="35" y="25" width="710" height="285" /></clipPath></defs>
    {!compact && <><text x="40" y="20" className="study-chart-muted" fontSize="11">PRICE · ₹ · HYPOTHETICAL EXAMPLE</text><text x="735" y="20" textAnchor="end" className="study-chart-muted" fontSize="10">NOT LIVE DATA</text></>}
    {[0,1,2,3,4].map(i=><g key={i}><line x1="35" x2={compact?590:740} y1={45+i*61} y2={45+i*61} className="study-grid" />{!compact&&<text x="30" y={49+i*61} textAnchor="end" fontSize="9" className="study-chart-muted">{(max-(max-min)*i/4).toFixed(0)}</text>}</g>)}
    <g clipPath={`url(#${uid})`}>
      {p.boundaries.map(([a,b],i)=><line key={i} x1={x(a[0])} y1={y(a[1])} x2={x(b[0])} y2={y(b[1])} className="study-boundary" strokeWidth={compact?2:1.6} strokeDasharray="7 4"/>)}
      {!compact && p.points.slice(1).flatMap((b,i)=>{
        const a=p.points[i]; if(!a)return [];
        return Array.from({length:4},(_,j)=>{
          const t=(j+1)/5, price=a[1]+(b[1]-a[1])*t, cx=x(a[0]+(b[0]-a[0])*t), up=b[1]>a[1];
          const open=price-(up?1.1:-1.1),close=price+(up?1.1:-1.1);
          return <g key={`${i}-${j}`} className={up?'study-bull-candle':'study-bear-candle'} opacity=".38"><line x1={cx} x2={cx} y1={y(price+2.5)} y2={y(price-2.5)} strokeWidth="1"/><rect x={cx-2.4} y={Math.min(y(open),y(close))} width="4.8" height={Math.max(2,Math.abs(y(open)-y(close)))}/></g>;
        });
      })}
      <polyline points={points} fill="none" className="study-price-line" strokeWidth={compact?3:2.6} strokeLinejoin="round" strokeLinecap="round"/>
      {!compact&&p.marks.map((m,i)=>{const pt=p.points[m.index]; return pt?<g key={m.label}><circle cx={x(pt[0])} cy={y(pt[1])} r="10" className="study-point"/><text x={x(pt[0])} y={y(pt[1])+3.5} textAnchor="middle" fontSize="10" className="study-point-text">{i+1}</text></g>:null;})}
      {stage==='scenario'&&<polyline points={projection.map(pos).join(' ')} fill="none" className={p.direction==='bull'?'study-projection-bull':'study-projection-bear'} strokeWidth="2.4" strokeDasharray="6 5"/>}
    </g>
    {!compact&&stage!=='formation'&&levels.map(l=><g key={l.name} className={`study-level-${l.role}`}><line x1={x(73)} x2="603" y1={y(l.value)} y2={y(l.value)} strokeWidth="1" strokeDasharray="4 4"/><rect x="605" y={y(l.value)-11} width="132" height="22" rx="3" className="study-label-bg"/><text x="613" y={y(l.value)+4} fontSize="11" fontWeight="600">{l.name} · ₹{l.value}</text></g>)}
    {!compact&&<><line x1="40" x2="740" y1="316" y2="316" className="study-grid"/><text x="40" y="333" className="study-chart-muted" fontSize="10">ILLUSTRATIVE VOLUME</text>
      {Array.from({length:38},(_,i)=>{const h=i<31?12+(31-i)*.5+(i%4)*3: i===32?46:22+(i%3)*5;return <rect key={i} x={40+i*14} y={385-h} width="7" height={h} className={i>=31?'study-volume-break':'study-volume-base'}/>;})}
      <text x="40" y="403" fontSize="10" className="study-chart-muted">Formation →</text><text x="462" y="403" fontSize="10" className="study-chart-muted">Confirmation</text><text x="735" y="403" textAnchor="end" fontSize="10" className="study-chart-muted">Dashed path = possible scenario</text>
    </>}
  </svg>;
}
