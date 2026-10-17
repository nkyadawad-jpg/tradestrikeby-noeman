import { useState } from 'react';
import { BookOpen, Check, Search, Triangle, TrendingUp, Activity, ArrowRight, AlertTriangle, SquareCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { STUDY_PATTERNS, STUDY_FAMILIES, fibonacciLevels, fibonacciExtensions, riskReward } from '@/lib/chart-study';
import { StudyPatternChart, type ChartStage } from './StudyPatternChart';
import { ModuleExplanation, type ModuleExplanationContent } from './ModuleExplanation';
import { ElliottWaveStudy } from './ElliottWaveStudy';
const guide:ModuleExplanationContent={title:'Chart pattern sheet',sections:[
  {title:'Purpose & inputs',items:['Visual education using deliberately schematic, hypothetical prices in rupees; not a stock scanner or Fyers feed.','26 common pattern examples, Fibonacci swing anchors, illustrative volume and market breadth. No catalogue can cover every market variation.']},
  {title:'Pattern checks',items:['Identify the preceding trend, repeated swings and valid boundaries before naming the pattern.','Use a completed breakout or rejection candle; compare volume and nearby higher-timeframe levels. A projected path is only one possibility.']},
  {title:'Outputs & risk',items:['Each lesson includes a chart with example entry, protective stop, target, measured objective and reward-to-risk.','Position size = rupee risk budget ÷ distance from entry to stop; costs, gaps and slippage can increase actual losses.']},
  {title:'Fibonacci, Elliott Wave, volume & breadth',items:['Fibonacci lessons separate two-anchor retracements from three-anchor A–B–C projections and explain sideways limitations.','Elliott Wave study explains standard impulse rules, corrections, Fibonacci anchors, hypothetical wave targets and separate trade/count invalidation. Counts remain provisional; ratios are guidelines, not promises.','Volume and breadth are contextual evidence, not independent entry signals. Their diagrams are invented teaching examples, not current market readings.']}
],note:'Educational study only, not investment advice. Real patterns are irregular and can fail. No success rate, probability or guaranteed return is implied. Short-side examples require an instrument and trading method that permit short exposure; cash-market overnight shorting is not assumed. Created & founded by NOEMAN YADAWAD.'};
function Checklist({title,items}:{title:string;items:string[]}) { return <div className="min-w-0"><h3 className="mb-3 text-sm font-semibold">{title}</h3><ul className="space-y-3">{items.map(item=><li key={item} className="flex gap-2 text-sm leading-relaxed text-muted-foreground"><SquareCheck className="mt-1 h-4 w-4 shrink-0 text-gold"/><span>{item}</span></li>)}</ul></div>; }
const rupees=(n:number)=>`₹${n.toFixed(2)}`;
export function ChartPatternSheet() {
  const [selected,setSelected]=useState(STUDY_PATTERNS[0]?.id ?? 'head-shoulders');
  const [family,setFamily]=useState('All'); const [query,setQuery]=useState(''); const [stage,setStage]=useState<ChartStage>('scenario');
  const p=STUDY_PATTERNS.find(p=>p.id===selected) ?? STUDY_PATTERNS[0];
  if(!p)return null;
  const filtered=STUDY_PATTERNS.filter(p=>(family==='All'||p.family===family)&&`${p.name} ${p.identify}`.toLowerCase().includes(query.toLowerCase()));
  return <section aria-label="Chart pattern sheet" className="min-w-0">
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-5">
      <div><div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-gold"><BookOpen className="h-4 w-4"/>THE TRADER’S STUDY ATLAS</div><h1 className="text-2xl font-semibold sm:text-3xl">Chart pattern sheet</h1><p className="mt-2 text-sm text-muted-foreground">Structure. Confirmation. Risk. Objective.</p></div>
      <div className="text-right text-xs text-muted-foreground"><span className="block text-xl font-semibold text-foreground">26</span>Pattern examples · Educational only</div>
    </div>
    <Tabs defaultValue="patterns" className="mt-4">
      <TabsList className="h-auto w-full flex-wrap justify-start gap-1 bg-transparent p-0">
        <TabsTrigger value="patterns" className="gap-2 border border-border px-4 py-2"><Triangle className="h-4 w-4"/>Pattern atlas</TabsTrigger>
        <TabsTrigger value="fibonacci" className="gap-2 border border-border px-4 py-2"><TrendingUp className="h-4 w-4"/>Fibonacci study</TabsTrigger>
        <TabsTrigger value="elliott" className="gap-2 border border-border px-4 py-2"><Activity className="h-4 w-4"/>Elliott Wave study</TabsTrigger>
        <TabsTrigger value="volume" className="gap-2 border border-border px-4 py-2"><Activity className="h-4 w-4"/>Volume & breadth</TabsTrigger>
      </TabsList>
      <TabsContent value="patterns" className="mt-6">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <label className="flex w-full min-w-0 items-center gap-2 text-sm lg:w-auto lg:flex-1"><span className="shrink-0 text-muted-foreground">Study</span><select aria-label="Choose a chart pattern" value={selected} onChange={e=>{setSelected(e.target.value);setStage('scenario');}} className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm">{STUDY_PATTERNS.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <div className="flex flex-wrap gap-1" aria-label="Pattern stages">{(['formation','confirmation','scenario'] as ChartStage[]).map((s,i)=><Button key={s} size="sm" variant={stage===s?'secondary':'ghost'} aria-pressed={stage===s} onClick={()=>setStage(s)}>{i+1} · {s[0]?.toUpperCase()}{s.slice(1)}</Button>)}</div>
        </div>
        <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">{p.name}</h2><span className={`text-xs font-medium ${p.direction==='bull'?'text-bull':'text-bear'}`}>{p.family} · {p.direction==='bull'?'Bullish example':'Bearish example'}</span></div>
            <div className="overflow-x-auto border-y border-border bg-panel py-3 sm:px-2"><StudyPatternChart pattern={p} stage={stage}/></div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">{p.marks.map((m,i)=><span key={m.label} className="flex items-center gap-2"><span className="grid h-5 w-5 place-items-center rounded-full border border-gold text-gold">{i+1}</span>{m.label}</span>)}</div>
            <div className="mt-5 grid grid-cols-2 gap-4 border-y border-border py-4 sm:grid-cols-4">
              {[['Entry',p.entry,'text-gold'],['Stop loss',p.stop,'text-bear'],['Target',p.target,'text-bull']].map(([label,value,tone])=><div key={String(label)}><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 text-xl font-semibold font-mono ${tone}`}>₹{value}</p></div>)}
              <div><p className="text-xs text-muted-foreground">Reward : risk</p><p className="mt-1 text-xl font-semibold font-mono">{riskReward(p).toFixed(2)} : 1</p></div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Example prices only. Solid line = schematic price history; dashed line = a possible future path, not a forecast. Real candles are irregular. A stop order does not guarantee its fill price.</p>
          </div>
          <div className="min-w-0 space-y-5 xl:border-l xl:border-border xl:pl-6">
            <LessonStep number="01" title="Recognise the structure" text={p.identify}/>
            <LessonStep number="02" title="Wait for confirmation" text={p.confirm}/>
            <LessonStep number="03" title="Plan the entry" text={p.entryRule}/>
            <LessonStep number="04" title="Define invalidation" text={p.stopRule}/>
            <LessonStep number="05" title="Measure the objective" text={p.targetRule}/>
          </div>
        </div>
        <div className="mt-6 grid gap-5 border-b border-border pb-6 md:grid-cols-3">
          <Checklist title="Context & volume" items={[p.context,p.volume]}/>
          <Checklist title="Measurement & sizing" items={[p.measure,`Per-unit risk = ₹${Math.abs(p.entry-p.stop)}. With a hypothetical ₹1,000 risk budget: floor(1,000 ÷ ${Math.abs(p.entry-p.stop)}) = ${Math.floor(1000/Math.abs(p.entry-p.stop))} units, before costs.`,`Example reward is ₹${Math.abs(p.target-p.entry)} per unit. An unattractive R:R can justify passing on an otherwise valid pattern.`]}/>
          <Checklist title="Failure & management" items={[p.trap,'Re-entry into the pattern weakens the breakout. Respect the planned invalidation; do not widen the stop to avoid a loss.','Consider partial profit at intervening levels. Trail only behind a newly confirmed swing; a measured target may never be reached.']}/>
        </div>
        <div className="mt-7 mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">The pattern library <span className="ml-2 text-sm font-normal text-muted-foreground">{filtered.length} examples</span></h2><label className="relative w-full sm:w-72"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground"/><Input aria-label="Search chart patterns" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search patterns…" className="pl-9"/></label></div>
        <div className="mb-4 flex flex-wrap gap-2">{STUDY_FAMILIES.map(f=><Button size="sm" key={f} variant={family===f?'secondary':'ghost'} aria-pressed={family===f} onClick={()=>setFamily(f)}>{f}</Button>)}</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map(item=><Button key={item.id} variant="outline" onClick={()=>{setSelected(item.id);setStage('scenario');}} aria-pressed={selected===item.id} className={`h-auto min-w-0 flex-col items-stretch gap-2 whitespace-normal p-3 text-left ${selected===item.id?'border-gold bg-gold/5':''}`}><span className="flex items-center justify-between gap-2 text-sm font-semibold"><span>{item.name}</span>{selected===item.id?<Check className="shrink-0 text-gold"/>:<ArrowRight className="shrink-0 text-muted-foreground"/>}</span><StudyPatternChart pattern={item} compact/><span className="text-[11px] font-normal text-muted-foreground">{item.family} · {item.direction==='bull'?'Bullish':'Bearish'}</span><span className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono"><span className="text-gold">E ₹{item.entry}</span><span className="text-bear">SL ₹{item.stop}</span><span className="text-bull">TP ₹{item.target}</span></span></Button>)}
        </div>
        {filtered.length===0&&<p className="border-y border-border py-10 text-center text-muted-foreground">No matching patterns.</p>}
      </TabsContent>
      <TabsContent value="fibonacci" className="mt-6"><FibonacciStudy/></TabsContent>
      <TabsContent value="elliott" className="mt-6"><ElliottWaveStudy/></TabsContent>
      <TabsContent value="volume" className="mt-6"><VolumeBreadthStudy/></TabsContent>
    </Tabs>
    <ModuleExplanation guide={guide}/>
  </section>;
}
function LessonStep({number,title,text}:{number:string;title:string;text:string}) { return <div className="flex gap-3"><span className="mt-0.5 font-mono text-xs text-gold">{number}</span><div><h3 className="text-sm font-semibold">{title}</h3><p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p></div></div>; }
function FibonacciStudy() {
  const [bull,setBull]=useState(true); const [mode,setMode]=useState('retracement');
  const [lowText,setLowText]=useState('100');const [highText,setHighText]=useState('160');const [cText,setCText]=useState('130');
  const low=Number(lowText),high=Number(highText),c=Number(cText);
  const valid=lowText.trim()!==''&&highText.trim()!==''&&Number.isFinite(low)&&Number.isFinite(high)&&low>0&&high>low;
  const validC=cText.trim()!==''&&Number.isFinite(c)&&c>low&&c<high;
  const a=bull?low:high,b=bull?high:low;
  const retracements=valid?fibonacciLevels(low,high,bull):[];
  const projections=valid&&validC?fibonacciExtensions(a,b,c):[];
  const ext=mode==='extension';
  const levels=ext?projections:retracements;
  const min=Math.min(low,...levels.map(l=>l.price))-12,max=Math.max(high,...levels.map(l=>l.price))+12;
  const y=(n:number)=>300-(n-min)/(max-min)*260;
  const points=ext?[[55,a],[245,b],[365,c]]:[[55,a],[245,b],[365,bull?high-(high-low)*.5:low+(high-low)*.5]];
  const last=points[points.length-1];
  return <div className="min-w-0">
    <div className="mb-5"><h2 className="text-xl font-semibold">Fibonacci: map the pullback, not the future</h2><p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">A swing-based reference for retracements and projections. The levels are areas to examine with price structure, not automatic orders.</p></div>
    <div className="flex flex-wrap gap-3 border-y border-border py-4"><div className="flex gap-1"><Button variant={bull?'secondary':'ghost'} aria-pressed={bull} onClick={()=>setBull(true)}>Bullish swing</Button><Button variant={!bull?'secondary':'ghost'} aria-pressed={!bull} onClick={()=>setBull(false)}>Bearish swing</Button></div><div className="flex gap-1"><Button variant={!ext?'secondary':'ghost'} aria-pressed={!ext} onClick={()=>setMode('retracement')}>Retracement · 2 anchors</Button><Button variant={ext?'secondary':'ghost'} aria-pressed={ext} onClick={()=>setMode('extension')}>Extension · A–B–C</Button></div></div>
    <div className="mt-4 flex flex-wrap gap-4">{[{label:'Swing low · ₹',value:lowText,set:setLowText},{label:'Swing high · ₹',value:highText,set:setHighText},...(ext?[{label:'Pullback C · ₹',value:cText,set:setCText}]:[])].map(f=><label key={f.label} className="w-40 text-xs text-muted-foreground">{f.label}<Input aria-label={f.label} type="number" min="0.01" step="0.01" value={f.value} onChange={e=>f.set(e.target.value)} className="mt-1 font-mono"/></label>)}</div>
    {!valid||ext&&!validC?<p role="alert" className="mt-4 text-sm text-bear">Use positive prices with the swing high above the low{ext?' and C strictly between them':''}.</p>:<>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]"><div className="min-w-0 overflow-x-auto border-y border-border bg-panel p-2">
        <svg viewBox="0 0 760 385" className="study-chart w-full min-w-[600px]" role="img" aria-label={`${bull?'Bullish':'Bearish'} Fibonacci ${mode} from ${rupees(a)} to ${rupees(b)}${ext?` with C at ${rupees(c)}`:''}`}>
          <text x="35" y="20" className="study-chart-muted" fontSize="11">HYPOTHETICAL SWING · ₹</text>
          {levels.map(l=><g key={l.ratio}><line x1="35" x2="525" y1={y(l.price)} y2={y(l.price)} className={l.ratio===.618?'study-fib-focus':'study-grid'} strokeDasharray="5 5"/><text x="540" y={y(l.price)+4} fontSize="12" className={l.ratio===.618?'study-fib-focus':'study-chart-muted'}>{(l.ratio*100).toFixed(1)}% · {rupees(l.price)}</text></g>)}
          <polyline points={points.map(([x,v])=>`${x},${y(v)}`).join(' ')} className="study-price-line" fill="none" strokeWidth="3" strokeLinejoin="round"/>
          {points.map(([x,v],i)=><g key={i}><circle cx={x} cy={y(v)} r="10" className="study-point"/><text x={x} y={y(v)+4} textAnchor="middle" fontSize="11" className="study-point-text">{['A','B','C'][i]}</text><text x={x} y="327" textAnchor="middle" fontSize="11" className="study-chart-muted">{['Start','Impulse end','Pullback'][i]}</text><text x={x} y="344" textAnchor="middle" fontSize="11" className="study-chart-muted">{rupees(v)}</text></g>)}
          {ext&&last&&projections[2]&&<polyline points={`${last[0]},${y(last[1])} 465,${y(projections[2].price)}`} className={bull?'study-projection-bull':'study-projection-bear'} fill="none" strokeWidth="2" strokeDasharray="6 5"/>}
          <text x="35" y="374" fontSize="11" className="study-chart-muted">{ext?'Dashed extension = planning scenario only':'Retracement: measure back from B toward A'}</text>
        </svg>
      </div><div className="space-y-5"><LessonStep number="01" title={bull?'Anchor from low A to high B':'Anchor from high A to low B'} text="Select one clear completed impulse on your chosen timeframe. Include the actual swing extremes (wicks) and keep the same anchoring method throughout."/><LessonStep number="02" title={ext?'Add the pullback anchor C':'Measure how much of A–B is retraced'} text={ext?`A three-point projection uses C + ratio × (B − A). Here A = ${rupees(a)}, B = ${rupees(b)}, C = ${rupees(c)}. A 100% projection repeats the impulse length from C.`:`Bullish level = high − ratio × (high − low). Bearish level = low + ratio × (high − low). The 50% midpoint is conventional, not a Fibonacci ratio.`}/><LessonStep number="03" title="Look for confluence, then a trigger" text="A level overlapping prior support/resistance or a confirmed pattern boundary is worth examining. Wait for a rejection or break/retest candle; place invalidation beyond structure, not simply on a ratio."/></div></div>
      <div className="mt-5 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-border text-muted-foreground"><tr><th className="py-3 pr-4">Level</th><th className="pr-4">Example price</th><th>Interpretation</th></tr></thead><tbody>{levels.map(l=><tr key={l.ratio} className="border-b border-border"><td className="py-3 pr-4 font-mono text-gold">{(l.ratio*100).toFixed(1)}%</td><td className="pr-4 font-mono">{rupees(l.price)}</td><td className="text-muted-foreground">{ext?(l.ratio===1?'Equal-length A–B projection from C':'Extended A–B planning objective from C'):(l.ratio===0?'B: impulse endpoint':l.ratio===1?'A: full retracement':l.ratio===.5?'Midpoint (not a Fibonacci ratio)':l.ratio===.786?'Deep pullback; reassess trend structure':l.ratio===.618?'Deeper retracement reference, not automatic support/resistance':'Shallow-to-moderate retracement reference')}</td></tr>)}</tbody></table></div>
    </>}
    <div className="mt-7 grid gap-6 md:grid-cols-3"><Checklist title="Trending continuation" items={['Best suited to a clear impulse followed by a controlled pullback. Bullish: low to high; bearish: high to low.','Watch 38.2%, 50% and 61.8% alongside structure. Strong trends can turn before these levels; deeper retracements can still recover.','A close through the impulse origin challenges the selected continuation swing. 78.6% is not a universal invalidation rule.']}/><Checklist title="Sideways & choppy markets" items={['In a defined range, prior range edges and the midpoint are usually more meaningful than repeatedly redrawn Fibonacci levels.','A clean swing inside a range can be measured, but its levels do not prove a trend continuation.','Do not choose new anchors merely to fit the latest price. Small overlapping swings produce many conflicting levels.']}/><Checklist title="Professional application" items={['Choose anchors on the context timeframe, then use the execution timeframe for a completed trigger. Do not mix unrelated swings.','Two-point external retracements and three-point projections are different tools; platform labels may differ. Verify the formula.','Plan risk first. Extensions can miss, overshoot or coincide with resistance/support. No ratio guarantees a reversal or target.']}/></div>
    <div className="mt-7 border-y border-border py-5"><h3 className="text-base font-semibold">Worked continuation plan · hypothetical</h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">Bullish swing A ₹100 → B ₹160; C forms at ₹130 (50% retracement). After a completed rejection and break of the rejection high, example entry ₹134, stop ₹126 below C, target ₹190 = C + 1.0 × (160 − 100). Risk ₹8, reward ₹56, R:R 7:1 before costs. Prior high ₹160 is an intervening resistance to manage, not ignore. The entry requires confirmation; touching ₹130 alone is not a buy signal.</p></div>
  </div>;
}
function EvidenceChart({breadth=false}:{breadth?:boolean}) {
  return <svg viewBox="0 0 720 330" className="study-chart w-full" role="img" aria-label={breadth?'Hypothetical price making higher highs while advance decline breadth makes lower highs':'Hypothetical volume contracting during consolidation then expanding at breakout'}>
    <text x="35" y="23" className="study-chart-muted" fontSize="11">{breadth?'PRICE & CUMULATIVE A/D · SEPARATE NORMALISED PANELS':'PRICE + VOLUME · ILLUSTRATIVE, NOT LIVE'}</text>
    {[55,105,155,205,255].map(y=><line key={y} x1="35" x2="690" y1={y} y2={y} className="study-grid"/>)}
    <polyline points={breadth?'40,150 115,110 185,137 265,83 345,116 425,59 495,91 570,39 660,69':'40,150 100,102 165,62 230,107 300,79 370,114 445,86 510,105 570,45 650,34'} fill="none" className="study-price-line" strokeWidth="3" strokeLinejoin="round"/>
    {breadth?<><text x="40" y="179" className="study-chart-muted" fontSize="11">A/D LINE · DIVERGENCE</text><polyline points="40,280 115,219 185,263 265,230 345,273 425,247 495,288 570,262 660,300" fill="none" className="study-projection-bear" strokeWidth="3"/><text x="685" y="42" textAnchor="end" className="study-fib-focus" fontSize="10">Price: higher highs</text><text x="685" y="318" textAnchor="end" className="study-chart-muted" fontSize="10">Breadth: lower highs · caution, not an automatic short</text></>:<><text x="40" y="194" className="study-chart-muted" fontSize="11">VOLUME · SAME CANDLE PERIOD</text>{Array.from({length:29},(_,i)=>{const h=i<7?50-i*3:i<23?28-i*.5:i===24?86:55;return <rect key={i} x={42+i*21} y={300-h} width="11" height={h} className={i>=23?'study-volume-break':'study-volume-base'}/>;})}<text x="305" y="321" fontSize="11" className="study-chart-muted">Contraction</text><text x="600" y="321" textAnchor="middle" fontSize="11" className="study-fib-focus">Breakout expansion</text></>}
  </svg>;
}
function VolumeBreadthStudy() {return <div>
  <h2 className="text-xl font-semibold">Participation behind the price</h2><p className="mt-2 text-sm text-muted-foreground">Volume asks “how much traded?” Breadth asks “how many stocks participated?” Neither replaces a price trigger.</p>
  <div className="mt-6 grid gap-6 lg:grid-cols-2"><div className="min-w-0"><h3 className="mb-3 text-base font-semibold">Volume: contraction → expansion</h3><div className="border-y border-border bg-panel py-3"><EvidenceChart/></div><div className="mt-5"><Checklist title="Read the evidence" items={['Volume often eases during a flag, triangle or handle and grows at confirmation. This is a tendency, not a mandatory universal law.','Relative volume = completed candle volume ÷ average volume of comparable prior completed candles. Example: 1,80,000 ÷ 1,00,000 = 1.8×.','Compare intraday volume at the same time of day. An unfinished candle or the opening auction can distort comparisons.','Breakout expansion adds conviction; low volume is a caution, not proof of failure. Price must still close beyond the trigger.','Index values may not have meaningful traded volume. Use an appropriate underlying basket, futures or ETF proxy with its limitations stated.']}/></div></div>
  <div className="min-w-0"><h3 className="mb-3 text-base font-semibold">Breadth: index strength vs participation</h3><div className="border-y border-border bg-panel py-3"><EvidenceChart breadth/></div><div className="mt-5"><Checklist title="Read the divergence" items={['Net advances = advancing stocks − declining stocks. A/D line today = prior A/D value + today’s net advances. Flat stocks are tracked separately.','Example: 320 advancing, 180 declining and 20 unchanged. Net advances +140; advance/decline ratio = 320 ÷ 180 = 1.78.','An index at a new high while its same-universe A/D line makes a lower high can indicate narrowing participation. It is not a timed sell signal.','Additional breadth: percentage above the 50/200 moving average, new highs minus new lows, sector participation and equal-weight vs cap-weight indices.','Keep the same universe, timeframe and constituent treatment. Do not compare NSE-wide breadth blindly with an unrelated narrow index.']}/></div></div></div>
  <div className="mt-7 grid gap-6 border-y border-border py-5 md:grid-cols-2"><Checklist title="Combine price, volume and breadth" items={['First: price forms a valid structure near a meaningful level. Second: a completed candle confirms the planned direction.','Third: volume and same-universe breadth support or caution against the move. Conflicting evidence may justify reducing risk or skipping.','Last: set a structural stop, realistic objective and position size. No confluence eliminates the possibility of failure.']}/><Checklist title="Common interpretation errors" items={['A/D ratio is undefined when declining stocks = 0; do not present infinity as a reliable score.','A rising A/D line can coexist with a falling cap-weighted index when a few heavyweight stocks decline.','News spikes, expiry activity, splits and data omissions can alter volume/breadth. Use clean data before drawing conclusions.']}/></div>
  <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-warn"><AlertTriangle className="h-4 w-4 shrink-0"/>All charts in this study sheet are hypothetical illustrations. No current volume, breadth or live trading signal is supplied.</p>
</div>;}
