import type { Candle } from '@/lib/indicators';
import { type MiCash } from '@/lib/mii-engine';

export function MarketPriceChart({ candles, symbol }: { candles: Candle[]; symbol: string }) {
  const cs=candles.slice(-120);if(cs.length<2)return <p className="py-10 text-center text-sm text-muted-foreground">At least two completed candles are required.</p>;
  const high=Math.max(...cs.map(c=>c.h)),low=Math.min(...cs.map(c=>c.l)),range=high-low||1;
  const y=(v:number)=>220-(v-low)/range*180,x=(i:number)=>70+i*700/Math.max(1,cs.length-1),width=Math.min(7,500/cs.length);
  return <div className="w-full min-w-0 overflow-hidden"><svg viewBox="0 0 840 275" role="img" aria-label={`${symbol} completed price candles`} className="study-chart w-full">
    {[0,.25,.5,.75,1].map(p=><g key={p}><line x1="70" x2="790" y1={y(low+range*p)} y2={y(low+range*p)} className="study-grid"/><text x="4" y={y(low+range*p)+4} fontSize="11" className="study-chart-muted">{(low+range*p).toFixed(2)}</text></g>)}
    {cs.map((c,i)=><g key={c.t} className={c.c>=c.o?'study-bull-candle':'study-bear-candle'}><title>{new Date(c.t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} · O {c.o} H {c.h} L {c.l} C {c.c} V {c.v}</title><line x1={x(i)} x2={x(i)} y1={y(c.h)} y2={y(c.l)}/><rect x={x(i)-width/2} y={y(Math.max(c.o,c.c))} width={width} height={Math.max(1,Math.abs(y(c.o)-y(c.c)))}/></g>)}
    <text x="70" y="254" fontSize="11" className="study-chart-muted">{new Date(cs[0]?.t??0).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})}</text><text x="790" y="254" fontSize="11" textAnchor="end" className="study-chart-muted">{new Date(cs.at(-1)?.t??0).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})}</text>
  </svg></div>;
}
export function InstitutionalFlowChart({ rows }: { rows: MiCash[] }) {
  if(!rows.length)return <p className="py-8 text-center text-muted-foreground text-sm">No official flow observations for this period.</p>;
  const max=Math.max(1,...rows.map(r=>Math.abs(r.net))),width=700/Math.max(1,rows.length);
  return <svg viewBox="0 0 800 220" role="img" aria-label="Reported FII DII net activity in crore" className="study-chart w-full">
    <line x1="70" x2="780" y1="100" y2="100" className="study-grid"/>
    <text x="4" y="30" fontSize="12" className="study-chart-muted">₹ Cr</text>
    {rows.map((r,i)=><g key={`${r.date}-${r.participant}`}><rect x={70+i*width+2} y={r.net>0?100-r.net/max*75:100} width={Math.max(2,width-6)} height={Math.max(1,Math.abs(r.net)/max*75)} className={r.net>=0?'study-bull-candle':'study-bear-candle'}><title>{r.date} {r.participant}: ₹{r.net.toLocaleString('en-IN')} Cr</title></rect><text x={70+i*width+width/2} y="195" fontSize="10" textAnchor="middle" className="study-chart-muted">{r.participant}</text></g>)}
  </svg>;
}