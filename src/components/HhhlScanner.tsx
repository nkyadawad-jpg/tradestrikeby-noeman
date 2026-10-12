import { useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Button } from '@/components/ui/button';
import { Tabs,TabsList,TabsTrigger,TabsContent } from '@/components/ui/tabs';
import { Dialog,DialogContent,DialogTitle } from '@/components/ui/dialog';
import { Play,Square,RefreshCw,Trash2,FileSpreadsheet,CheckSquare,BellRing } from 'lucide-react';
import { toast } from 'sonner';
import { HHHL_DEFAULT,type HhhlConfig } from '@/lib/hhhl-scan';
import { scanHhhlMarket,HHHL_OPTION_INDICES,hhhlHistory,saveHhhlHistory,type HhhlRow } from '@/lib/hhhl.functions';
import { FNO_STOCKS,FNO_LIST_AS_OF } from '@/lib/fno-universe';
import { PA_UNIVERSE_500 } from '@/lib/pa-universe';
import { NSE_ALL } from '@/lib/nse-all';
import { downloadXlsx } from '@/lib/exporters';
import { HhhlChart } from './HhhlChart';
import { TradePoster } from './TradePoster';
import { SaveToSticky } from './SaveToSticky';
import reference from '@/assets/hhhl-option-reference.asset.json';

const fmt=(n:number|null|undefined)=>n==null||!Number.isFinite(n)?'Unavailable':n.toLocaleString('en-IN',{maximumFractionDigits:2});
const ist=(t:number|null|undefined)=>t?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'—';
const selectClass='h-9 min-w-0 rounded border border-border bg-background px-2 text-xs';
const ALERTED_KEY='tradestrike-hhhl-first-entry-alerted';

export const HHHL_STATUSES=['SCANNING','HH:HL CONFIRMED','APPROACHING 61.8%','61.8% ZONE REACHED','WAITING FOR CONFIRMATION','FIRST ENTRY CONFIRMED','UNDERLYING SETUP VALID — OPTION NOT ELIGIBLE','INVALIDATED','EXPIRED'] as const;
type Status=typeof HHHL_STATUSES[number];
/** Presentation-only mapping from engine stage + option validation to the strategy's status names. */
function statusOf(r:HhhlRow,approach:number):Status{
  if(r.stage==='SETUP INVALIDATED')return 'INVALIDATED';
  if(r.stage==='SETUP EXPIRED')return 'EXPIRED';
  if(r.stage==='ENTRY CONFIRMED')return r.plan&&r.option&&!r.dataFlags.some(f=>/stale/i.test(f))?'FIRST ENTRY CONFIRMED':'UNDERLYING SETUP VALID — OPTION NOT ELIGIBLE';
  if(r.stage==='61.8% ZONE REACHED')return '61.8% ZONE REACHED';
  if(r.stage==='WAITING FOR BULLISH CONFIRMATION')return 'WAITING FOR CONFIRMATION';
  return r.distance<=approach?'APPROACHING 61.8%':'HH:HL CONFIRMED';
}
const tone=(s:Status)=>s==='FIRST ENTRY CONFIRMED'?'border-bull bg-bull/15 text-bull':s==='INVALIDATED'||s==='EXPIRED'?'border-bear/50 text-bear opacity-70':s==='UNDERLYING SETUP VALID — OPTION NOT ELIGIBLE'?'border-gold/60 text-gold':'border-border text-foreground';
const kind=(r:HhhlRow)=>r.category==='Index'?'Index Option':'Stock Option';
const fib618=(r:HhhlRow)=>r.high.p-.618*(r.high.p-r.low.p);
const confirmReason=(r:HhhlRow)=>r.checks.filter(x=>x.pass&&x.label!=='Structure intact').map(x=>x.label).join(', ')||'—';

export function HhhlScanner(){
 const [cfg,setCfg]=useState<HhhlConfig>({...HHHL_DEFAULT}),[tf,setTf]=useState<'15'|'60'>('60'),[size,setSize]=useState('250');
 const [rows,setRows]=useState<HhhlRow[]>([]),[memory,setMemory]=useState<{snapshot:HhhlRow;events:unknown[]}[]>([]),[selected,setSelected]=useState<HhhlRow|null>(null);
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[miss,setMiss]=useState<{symbol:string;reason:string}[]>([]),[tab,setTab]=useState('scan');
 const [search,setSearch]=useState(''),[kindF,setKindF]=useState('all'),[status,setStatus]=useState('all'),[structure,setStructure]=useState('all'),[liq,setLiq]=useState('all'),[minScore,setMinScore]=useState(0),[distance,setDistance]=useState(100),[minRR,setMinRR]=useState(0),[sort,setSort]=useState('rank'),[approach,setApproach]=useState(5),[showInactive,setShowInactive]=useState(false);
 const [watching,setWatching]=useState(false),[alertsList,setAlertsList]=useState<HhhlRow[]>([]),[lastCheck,setLastCheck]=useState<number|null>(null);
 const stop=useRef(false),run=useServerFn(scanHhhlMarket),read=useServerFn(hhhlHistory),save=useServerFn(saveHhhlHistory);
 const alerted=useRef(new Set<string>()),rowsRef=useRef<HhhlRow[]>([]),lastBar=useRef(0),watchBusy=useRef(false);rowsRef.current=rows;

 const all=[...new Set([...FNO_STOCKS,...PA_UNIVERSE_500,...NSE_ALL])];
 const universe:string[]=size==='idx'?[...HHHL_OPTION_INDICES]:size==='250'?FNO_STOCKS.slice(0,250):size==='all'?all:all.slice(0,Number(size));
 const update=(key:keyof HhhlConfig,value:unknown)=>setCfg(p=>({...p,[key]:value}));

 useEffect(()=>{try{const s=JSON.parse(localStorage.getItem(ALERTED_KEY)??'[]');if(Array.isArray(s))s.forEach(x=>typeof x==='string'&&alerted.current.add(x));}catch{/* ignore */}},[]);
 async function refresh(){try{const saved=await read({data:{action:'read'}});setMemory(saved.map(x=>({snapshot:x.snapshot as unknown as HhhlRow,events:Array.isArray(x.events)?x.events:[]})));}catch(e){toast.error(e instanceof Error?e.message:'History unavailable');}}
 useEffect(()=>{if(tab==='memory'||tab==='events')void refresh();},[tab]);

 function beep(){try{const a=new AudioContext();[0,.35].forEach(d=>{const o=a.createOscillator(),g=a.createGain();o.frequency.value=880;o.connect(g);g.connect(a.destination);g.gain.setValueAtTime(.2,a.currentTime+d);o.start(a.currentTime+d);o.stop(a.currentTime+d+.25);});}catch{/* audio blocked */}}
 /** One alert per unique setup id (impulse anchors); only for a fresh first-entry confirmation on the latest completed candle. */
 function fireAlerts(list:HhhlRow[]){
  const fresh=list.filter(r=>r.entryType==='FIRST ENTRY'&&statusOf(r,approach)==='FIRST ENTRY CONFIRMED'&&r.confirmedAt!=null&&r.confirmedAt===r.updatedAt&&!alerted.current.has(r.id));
  if(!fresh.length)return;
  fresh.forEach(r=>alerted.current.add(r.id));try{localStorage.setItem(ALERTED_KEY,JSON.stringify([...alerted.current].slice(-500)));}catch{/* ignore */}
  setAlertsList(p=>[...fresh,...p].slice(0,30));beep();
  for(const r of fresh){const msg=`${r.symbol} ${r.option?.strike} CE ${r.option?.expiry} · ${r.tf==='60'?'1H':'15M'} · premium ₹${fmt(r.option?.ltp)} · entry ₹${fmt(r.plan?.entry)} · SL ₹${fmt(r.plan?.stop)} · TP ₹${fmt(r.plan?.target)} (1:${r.plan?.rr})`;
   toast.success(`FIRST ENTRY CONFIRMED — ${msg}`,{duration:120000,action:{label:'Chart',onClick:()=>setSelected(r)}});
   try{if('Notification' in window&&Notification.permission==='granted')new Notification('FIRST ENTRY CONFIRMED',{body:msg});}catch{/* ignore */}}
 }

 async function scan(){stop.current=false;setBusy(true);setProgress(0);setMiss([]);const found:HhhlRow[]=[],fail:{symbol:string;reason:string}[]=[];let historyFailed=false;
  try{for(let i=0;i<universe.length&&!stop.current;i+=3){const r=await run({data:{symbols:universe.slice(i,i+3),tf,config:cfg}});if(r.error)throw new Error(r.error);
   const firstOnly=r.rows.filter(x=>x.entryType==='FIRST ENTRY');found.push(...firstOnly);fail.push(...r.missing);setRows([...found]);setMiss([...fail]);setProgress(Math.min(i+3,universe.length));fireAlerts(firstOnly);
   if(firstOnly.length){try{await save({data:{rows:firstOnly}});}catch{historyFailed=true;}}}
   if(historyFailed)toast.error('Results are visible, but private history could not be saved. Reconnect Fyers and retry.');}
  catch(e){toast.error(e instanceof Error?e.message:'Scan failed');}finally{setBusy(false);}}

 /** Re-checks pending setups after every completed candle during market hours. */
 async function watchTick(){if(watchBusy.current||busy)return;const ms=(tf==='60'?60:15)*60000,now=Date.now()+19800000,mins=Math.floor(now/60000)%1440,day=new Date(now).getUTCDay();
  if(day===0||day===6||mins<9*60+16||mins>15*60+35)return;const bar=Math.floor((now-556*60000)/ms);if(bar===lastBar.current)return;lastBar.current=bar;
  const pending=['APPROACHING 61.8%','61.8% ZONE REACHED','WAITING FOR CONFIRMATION'];
  const symbols=[...new Set(rowsRef.current.filter(r=>pending.includes(statusOf(r,approach))).map(r=>r.symbol))];if(!symbols.length)return;watchBusy.current=true;
  try{let next=[...rowsRef.current];for(let i=0;i<symbols.length;i+=3){const part=symbols.slice(i,i+3);const r=await run({data:{symbols:part,tf,config:cfg}});if(r.error){toast.error(r.error);break;}const firstOnly=r.rows.filter(x=>x.entryType==='FIRST ENTRY');
   // Keep the recorded first-entry signal frozen: never overwrite an already-alerted setup.
   const keep=next.filter(x=>!part.includes(x.symbol)||alerted.current.has(x.id));next=[...keep,...firstOnly.filter(x=>!keep.some(k=>k.id===x.id))];fireAlerts(firstOnly);try{if(firstOnly.length)await save({data:{rows:firstOnly}});}catch{/* shown on next scan */}}
   setRows(next);setLastCheck(Date.now());}finally{watchBusy.current=false;}}
 useEffect(()=>{if(!watching)return;lastBar.current=0;void watchTick();const id=window.setInterval(()=>void watchTick(),45000);return()=>window.clearInterval(id);// eslint-disable-next-line react-hooks/exhaustive-deps
 },[watching,tf]);
 const toggleWatch=()=>{if(!watching&&'Notification' in window&&Notification.permission==='default')void Notification.requestPermission();setWatching(w=>!w);};

 const source=(tab==='memory'?memory.map(x=>x.snapshot):rows).filter(r=>r.entryType==='FIRST ENTRY');
 const rank=(r:HhhlRow)=>r.score+(statusOf(r,approach)==='FIRST ENTRY CONFIRMED'?20:0)+Math.max(0,10-r.distance)+(r.option?.spread!=null?Math.max(0,5-r.option.spread):0);
 const visible=source.filter(r=>{const s=statusOf(r,approach);return r.symbol.includes(search.toUpperCase())&&(kindF==='all'||kind(r)===kindF)&&(status==='all'||s===status)&&(structure==='all'||r.structure===structure)&&(liq==='all'||(liq==='ok'?!!r.plan:!r.plan))&&(showInactive||tab==='memory'||(s!=='INVALIDATED'&&s!=='EXPIRED'))&&r.score>=minScore&&r.distance<=distance&&(r.plan?.rr??0)>=minRR;})
  .sort((a,b)=>sort==='distance'?a.distance-b.distance:sort==='score'?b.score-a.score:sort==='rr'?(b.plan?.rr??0)-(a.plan?.rr??0):sort==='liquidity'?(a.option?.spread??999)-(b.option?.spread??999):sort==='updated'?b.updatedAt-a.updatedAt:rank(b)-rank(a));
 const pendingCount=rows.filter(r=>['APPROACHING 61.8%','61.8% ZONE REACHED','WAITING FOR CONFIRMATION'].includes(statusOf(r,approach))).length;

 const exportRows=()=>downloadXlsx(source.map(r=>({Underlying:r.symbol,InstrumentType:kind(r),Timeframe:r.tf==='60'?'1H':'15M',Structure:r.structure,SwingLow:r.low.p,SwingLowTime:ist(r.low.t),SwingHigh:r.high.p,SwingHighTime:ist(r.high.t),Fib618:fib618(r),DistancePct:r.distance,Status:statusOf(r,approach),EntryType:'FIRST ENTRY',UnderlyingTrigger:r.trigger,Invalidation:r.invalidation,ConfirmedAt:ist(r.confirmedAt),Confirmation:confirmReason(r),Option:r.option?.symbol??'Unavailable',Strike:r.option?.strike,Expiry:r.option?.expiry,Premium:r.option?.ltp,Spread:r.option?.spread,Liquidity:r.optionStatus,OptionEntry:r.plan?.entry,OptionStop:r.plan?.stop,OptionTarget:r.plan?.target,RR:r.plan?.rr,LotSize:r.option?.lotSize,LossPerLot:r.plan&&r.option?.lotSize?r.plan.risk*r.option.lotSize:null,RewardPerLot:r.plan&&r.option?.lotSize?(r.plan.target-r.plan.entry)*r.option.lotSize:null,Score:r.score,UpdatedAt:ist(r.updatedAt),Flags:r.dataFlags.join('; '),Settings:JSON.stringify(r.config??cfg)})),'HHHL-first-entry','HHHL');

 const headers=['Underlying','Type','TF','Structure','Swing low','Swing high','Fib 61.8%','Distance','Setup stage','Entry type','Option contract','Premium','Liquidity','Stop-loss','Target','R:R','Score','Updated IST',''];
 return <section className="space-y-5">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">HH:HL 1:6 TP — First-Entry Option Scanner</h2><p className="text-xs text-muted-foreground">HH:HL on the underlying chart → 61.8% retracement → bullish confirmation → Call option validation → FIRST ENTRY alert</p></div>
   <div className="flex gap-2"><Button asChild variant="outline" size="sm"><a href="/api/public/fyers-login">Connect Fyers</a></Button><Button variant="outline" size="sm" onClick={exportRows} disabled={!source.length}><FileSpreadsheet className="mr-2 h-4 w-4"/>Excel</Button><Button onClick={()=>busy?stop.current=true:void scan()}><span className="mr-2">{busy?<Square className="h-4 w-4"/>:<Play className="h-4 w-4"/>}</span>{busy?'Stop':'Scan'}</Button></div></div>

  <div className="flex flex-wrap items-end gap-3">
   <label className="grid gap-1 text-xs">Universe<select aria-label="HHHL universe" className={selectClass} value={size} onChange={e=>setSize(e.target.value)} disabled={busy}><option value="250">Top 250 F&O stocks</option><option value="500">Top 500 stocks</option><option value="1000">Top 1,000 stocks</option><option value="2000">Top 2,000 stocks</option><option value="all">All supported stocks</option><option value="idx">Supported index options ({HHHL_OPTION_INDICES.length})</option></select></label>
   <label className="grid gap-1 text-xs">Timeframe<select aria-label="Timeframe" className={selectClass} value={tf} onChange={e=>setTf(e.target.value==='15'?'15':'60')} disabled={busy}><option value="60">1 Hour</option><option value="15">15 Minutes</option></select></label>
   <label className="grid gap-1 text-xs">Call preference<select className={selectClass} value={cfg.strike} onChange={e=>update('strike',e.target.value)} disabled={busy}><option value="ATM">ATM CE</option><option value="ITM1">1 strike ITM CE</option><option value="ITM2">2 strikes ITM CE</option></select></label>
   <label className="grid gap-1 text-xs">Primary target<select className={selectClass} value={cfg.primaryRR} onChange={e=>update('primaryRR',Number(e.target.value))} disabled={busy}><option value="4">1:4</option><option value="5">1:5</option></select></label>
   <span className="text-xs text-muted-foreground">{universe.length} underlyings · F&O list {FNO_LIST_AS_OF} · {progress}/{universe.length} checked · Non-F&O names can show structure only, never a trade</span></div>

  <div className="rounded-md border border-gold/50 p-3 space-y-2">
   <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="flex items-center gap-2 text-sm font-semibold"><BellRing className="h-4 w-4 text-gold"/>First-entry alerts</p><p className="text-xs text-muted-foreground">Scan alerts immediately on any fresh FIRST ENTRY CONFIRMED. Turn on watching to re-check the {pendingCount} pending setups after every completed {tf==='60'?'1-hour':'15-minute'} candle (market hours) — sound, pop-up and browser notification, once per setup. Keep this page open.{lastCheck?` Last check ${ist(lastCheck)} IST.`:''}</p></div>
    <Button variant={watching?'default':'outline'} size="sm" onClick={toggleWatch} disabled={!rows.length&&!watching}>{watching?'Watching — stop':'Start watching'}</Button></div>
   {alertsList.length>0&&<div className="space-y-2">{alertsList.map(r=><div key={r.id} className="rounded border border-bull bg-bull/10 p-2 text-xs space-y-1">
    <p><b className="text-bull">FIRST ENTRY CONFIRMED</b> · {r.symbol} ({kind(r)}) · {r.option?.symbol} · {r.option?.strike} CE · exp {r.option?.expiry} · {r.tf==='60'?'1H':'15M'} · signal {ist(r.confirmedAt)} IST <Button variant="link" className="h-auto p-0 ml-1" onClick={()=>setSelected(r)}>Open chart</Button></p>
    <p>Underlying trigger {fmt(r.trigger)} · Fib 61.8% {fmt(fib618(r))} · HH {fmt(r.high.p)} · HL {fmt(r.low.p)} · Confirmation: {confirmReason(r)}</p>
    <p>Premium ₹{fmt(r.option?.ltp)} · Entry ₹{fmt(r.plan?.entry)} · Stop ₹{fmt(r.plan?.stop)} · Target ₹{fmt(r.plan?.target)} (1:{r.plan?.rr}) · Spread {fmt(r.option?.spread)}% · {r.optionStatus} · Data: completed candle {ist(r.updatedAt)}</p></div>)}
    <Button variant="ghost" size="sm" onClick={()=>setAlertsList([])}>Clear alert list</Button></div>}
  </div>

  <details className="border-y border-border py-3"><summary className="cursor-pointer text-sm font-medium">Strategy & option risk settings</summary><div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
   {(['pivot','tolerance','maxAge','volumeMult','maxSpread','minVolume','minOI','maxPremium','minDte'] as const).map(key=><label key={key} className="grid gap-1 text-xs">{{pivot:'Pivot confirmation candles',tolerance:'61.8% zone tolerance (± % of impulse)',maxAge:'Setup expiry (bars after HH)',volumeMult:'Volume multiple',maxSpread:'Maximum bid-ask spread (%)',minVolume:'Minimum option volume',minOI:'Minimum option OI',maxPremium:'Maximum premium',minDte:'Minimum days to expiry'}[key]}<input className={selectClass} type="number" step={key==='tolerance'||key==='volumeMult'||key==='maxSpread'?'.1':'1'} value={cfg[key]} onChange={e=>update(key,Number(e.target.value))}/></label>)}
   <label className="grid gap-1 text-xs">"Approaching" distance (% of impulse)<input className={selectClass} type="number" value={approach} onChange={e=>setApproach(Number(e.target.value))}/></label>
   <label className="grid gap-1 text-xs">Confirmation rule<select className={selectClass} value={cfg.confirmation} onChange={e=>update('confirmation',e.target.value)}><option value="any">Any (rejection / engulfing / breakout)</option><option value="rejection">Bullish rejection</option><option value="engulfing">Bullish engulfing</option><option value="breakout">Local breakout</option></select></label>
   <label className="flex gap-2 text-xs"><input type="checkbox" checked={cfg.requireVolume} onChange={e=>update('requireVolume',e.target.checked)}/>Require volume expansion</label></div></details>

  <Tabs value={tab} onValueChange={setTab}><TabsList className="flex flex-wrap h-auto"><TabsTrigger value="scan">Scanner ({rows.length})</TabsTrigger><TabsTrigger value="memory">Setup History</TabsTrigger><TabsTrigger value="events">Event History</TabsTrigger></TabsList>
  {['scan','memory'].map(t=><TabsContent key={t} value={t}>
   <div className="my-3 flex flex-wrap items-end gap-2">
    <input aria-label="Search underlying" className={selectClass} placeholder="Search" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Instrument type" className={selectClass} value={kindF} onChange={e=>setKindF(e.target.value)}><option value="all">Stock + index options</option><option>Stock Option</option><option>Index Option</option></select>
    <select aria-label="Setup stage" className={selectClass} value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All stages</option>{HHHL_STATUSES.filter(x=>x!=='SCANNING').map(x=><option key={x}>{x}</option>)}</select>
    <select aria-label="Structure" className={selectClass} value={structure} onChange={e=>setStructure(e.target.value)}><option value="all">All HH:HL status</option>{['HH:HL Confirmed','HH:HL Developing','Structure Weakening','Structure Invalidated'].map(x=><option key={x}>{x}</option>)}</select>
    <select aria-label="Liquidity" className={selectClass} value={liq} onChange={e=>setLiq(e.target.value)}><option value="all">All liquidity</option><option value="ok">Eligible option plan</option><option value="no">Not eligible</option></select>
    <label className="text-xs">Min score<input className={`${selectClass} ml-1 w-16`} type="number" value={minScore} onChange={e=>setMinScore(Number(e.target.value))}/></label>
    <label className="text-xs">Max distance %<input className={`${selectClass} ml-1 w-16`} type="number" value={distance} onChange={e=>setDistance(Number(e.target.value))}/></label>
    <label className="text-xs">Min R:R<input className={`${selectClass} ml-1 w-16`} type="number" value={minRR} onChange={e=>setMinRR(Number(e.target.value))}/></label>
    {t==='scan'&&<label className="flex gap-1 text-xs"><input type="checkbox" checked={showInactive} onChange={e=>setShowInactive(e.target.checked)}/>Show invalidated / expired</label>}
    <select aria-label="Sort results" className={selectClass} value={sort} onChange={e=>setSort(e.target.value)}><option value="rank">Rank (quality + proximity + confirmation + liquidity)</option><option value="score">Score</option><option value="distance">Distance to zone</option><option value="liquidity">Tightest spread</option><option value="rr">R:R</option><option value="updated">Latest update</option></select>
    {t==='memory'&&<Button variant="outline" size="icon" aria-label="Refresh history" onClick={()=>void refresh()}><RefreshCw className="h-4 w-4"/></Button>}</div>
   <div className="overflow-x-auto border-y border-border"><table className="w-full text-xs"><thead><tr className="border-b border-border text-left">{headers.map(x=><th className="whitespace-nowrap p-2" key={x}>{x}</th>)}</tr></thead>
    <tbody>{visible.map(r=>{const s=statusOf(r,approach);return <tr key={r.id} className={`border-b border-border ${s==='FIRST ENTRY CONFIRMED'?'bg-bull/10':s==='INVALIDATED'||s==='EXPIRED'?'opacity-60':''}`}>
     <td className="p-2"><Button variant="link" className="h-auto p-0" onClick={()=>setSelected(r)}>{r.symbol}</Button><p className="text-muted-foreground">{r.category}</p></td>
     <td className="p-2 whitespace-nowrap">{kind(r)}</td><td className="p-2">{r.tf==='60'?'1H':'15M'}</td><td className="p-2">{r.structure}</td>
     <td className="p-2 whitespace-nowrap">{fmt(r.low.p)}<p className="text-muted-foreground">{ist(r.low.t)}</p></td><td className="p-2 whitespace-nowrap">{fmt(r.high.p)}<p className="text-muted-foreground">{ist(r.high.t)}</p></td>
     <td className="p-2">{fmt(fib618(r))}</td><td className="p-2">{fmt(r.distance)}%</td>
     <td className="p-2"><span className={`inline-block rounded border px-1.5 py-0.5 font-semibold ${tone(s)}`}>{s}</span></td><td className="p-2">FIRST ENTRY</td>
     <td className="p-2 whitespace-nowrap">{r.option?<>{r.option.symbol}<p className="text-gold">{r.option.strike} CE · {r.option.expiry}</p></>:'Unavailable'}</td>
     <td className="p-2 whitespace-nowrap">{r.option?`₹${fmt(r.option.ltp)}`:'—'}<p className="text-muted-foreground">{r.option?.candles.length?ist(r.option.candles[r.option.candles.length-1]!.t):''}</p></td>
     <td className="p-2 min-w-48">{r.optionStatus}</td><td className="p-2">{r.plan?`₹${fmt(r.plan.stop)}`:'—'}</td><td className="p-2">{r.plan?`₹${fmt(r.plan.target)}`:'—'}</td><td className="p-2">{r.plan?`1:${r.plan.rr}`:'—'}</td>
     <td className="p-2 font-semibold text-gold">{r.score}</td><td className="p-2 whitespace-nowrap">{ist(r.updatedAt)}</td>
     <td>{t==='memory'&&<Button aria-label={`Delete ${r.symbol} setup`} variant="ghost" size="icon" onClick={()=>{if(window.confirm(`Delete this ${r.symbol} setup?`))void read({data:{action:'delete',id:r.id}}).then(refresh).catch(()=>toast.error('Delete failed'));}}><Trash2 className="h-4 w-4"/></Button>}</td></tr>;})}</tbody></table>
    {!visible.length&&<p className="py-12 text-center text-sm text-muted-foreground">{source.length?'No setups match these filters.':'No results yet. Connect Fyers and press Scan.'}</p>}</div>
   {t==='scan'&&miss.length>0&&<details className="mt-3 text-xs"><summary>{miss.length} underlyings with no valid structure or missing data</summary>{miss.map((x,i)=><p key={`${x.symbol}-${i}`}>{x.symbol}: {x.reason}</p>)}</details>}
  </TabsContent>)}
  <TabsContent value="events"><h3 className="my-3 font-medium">Recorded stage changes</h3>{memory.flatMap(x=>x.events.map((event,i)=>{const e=event as {at?:number;stage?:string;price?:number;fib?:{ratio:number;price:number}[];option?:HhhlRow['option'];plan?:HhhlRow['plan']};return <div key={`${x.snapshot.id}-${i}`} className="border-b border-border py-3 text-xs"><Button variant="link" className="h-auto p-0" onClick={()=>setSelected(x.snapshot)}>{x.snapshot.symbol} · {x.snapshot.tf==='60'?'1H':'15M'}</Button> · {e.stage} · {e.at?ist(e.at):''}<p>Underlying {fmt(e.price)} · Fib 61.8% {fmt(e.fib?.find(f=>f.ratio===.618)?.price)} · {e.option?.symbol??'No eligible option'} · Stop ₹{fmt(e.plan?.stop)} · Target ₹{fmt(e.plan?.target)}</p></div>;}))}{!memory.length&&<p className="py-8 text-sm text-muted-foreground">No recorded events. History is private to your verified Fyers account.</p>}</TabsContent>
  </Tabs>

  <figure className="border-t border-border pt-5"><figcaption className="mb-3 text-sm font-medium">Your supplied option-price chart · reference only, not a live signal</figcaption><img src={reference.url} alt="Supplied option chart with HH HL, Fibonacci retracement, first entry and target annotations" className="h-auto w-full rounded border border-border"/></figure>

  <div className="border border-border rounded-md p-4 text-xs space-y-2"><h3 className="font-semibold text-sm">HH:HL first-entry method & limits</h3>{[
   'Sequence: valid HH:HL on the underlying chart → confirmed bullish impulse → 61.8% retracement → bullish confirmation candle → Call option validation → FIRST ENTRY alert.',
   'Structure: four alternating swing pivots, each confirmed only after the set number of later completed candles (no look-ahead). Higher high and higher low required; a low at or below the impulse low invalidates.',
   'Fibonacci from impulse low L to high H: 61.8% = H − 0.618 × (H − L), zone ± tolerance of the range. Touching the zone alone never gives an entry.',
   'Confirmation on a completed candle after the touch: bullish rejection, bullish engulfing or local breakout (your choice), optional volume expansion. The alert fires on that candle — it does not wait for targets or a second entry.',
   'Option: ATM / 1 ITM / 2 ITM Call from the nearest expiry, checked for spread, volume, OI, premium, days to expiry and fresh premium candles. If any fails, status is UNDERLYING SETUP VALID — OPTION NOT ELIGIBLE and no trade is shown.',
   'Option plan uses actual premium only: entry = high of the latest completed option candle, stop = lowest option low (up to 10 candles) since the zone touch, R = E − S, target = E + k × R (k = 4 or 5). Underlying prices are never copied into the premium plan.',
   'Alerts fire once per setup (identified by its impulse anchors); a recorded first entry is never overwritten by later scans. Charges, slippage and provider quote timestamps are not available from Fyers here and are labelled unavailable.',
   'Score is rule-based quality, not probability. A 1:4 or 1:5 ratio is a plan, not a guaranteed return. No order execution.'
  ].map(x=><p key={x} className="flex gap-2"><CheckSquare className="h-4 w-4 shrink-0 text-gold"/>{x}</p>)}</div>

  <Dialog open={!!selected} onOpenChange={open=>{if(!open)setSelected(null);}}><DialogContent className="max-h-[90vh] max-w-6xl overflow-y-auto"><DialogTitle>{selected?.symbol} · HH:HL first entry</DialogTitle>{selected&&(()=>{const s=statusOf(selected,approach);return <>
   <p className={`inline-block rounded border px-2 py-1 text-sm font-bold ${tone(s)}`}>{s}{selected.confirmedAt?` · trigger candle ${ist(selected.confirmedAt)} IST`:''}</p>
   <h4 className="text-sm font-medium">Underlying chart — HH/HL, Fibonacci, invalidation, confirmation</h4><HhhlChart row={selected}/>
   <h4 className="text-sm font-medium">Option premium chart — {selected.option?.symbol??'no eligible contract'}</h4>{selected.option?<HhhlChart row={selected} option/>:<p className="text-xs text-muted-foreground">{selected.optionStatus}</p>}
   <div className="grid gap-1 text-xs md:grid-cols-2"><p>Underlying trigger: {fmt(selected.trigger)}</p><p>Fib 61.8%: {fmt(fib618(selected))}</p><p>Structural invalidation: {fmt(selected.invalidation)}</p><p>Contract: {selected.option?`${selected.option.symbol} · ${selected.option.strike} CE · ${selected.option.expiry}`:'Unavailable'}</p><p>Premium: ₹{fmt(selected.option?.ltp)}</p><p>Entry / Stop / Target: ₹{fmt(selected.plan?.entry)} / ₹{fmt(selected.plan?.stop)} / ₹{fmt(selected.plan?.target)}</p><p>Loss / reward per lot: {selected.plan&&selected.option?.lotSize?`₹${fmt(selected.plan.risk*selected.option.lotSize)} / ₹${fmt((selected.plan.target-selected.plan.entry)*selected.option.lotSize)}`:'Unavailable'}</p><p>Spread: {fmt(selected.option?.spread)}% · Volume {fmt(selected.option?.volume)} · OI {fmt(selected.option?.oi)}</p></div>
   <SaveToSticky snapshot={()=>({module:'HH:HL 1:6 TP',symbol:selected.symbol,direction:'bull',score:selected.score,entry:selected.plan?.entry,stop:selected.plan?.stop,targets:selected.plan?[selected.plan.target]:[],stats:[['Status',s],['Option',selected.option?.symbol??'Unavailable'],['Fib 61.8%',fmt(fib618(selected))]]})}/>
   {selected.plan&&<TradePoster d={{module:'HH:HL 1:6 TP',symbol:selected.symbol,subtitle:`${selected.option?.symbol} · FIRST ENTRY`,direction:'bull',badge:s,score:selected.score,grade:'Rule-based quality',entry:selected.plan.entry,entryType:'FIRST ENTRY',entryNote:selected.plan.method,stop:selected.plan.stop,t1:selected.plan.target,risk:selected.plan.risk,rr1:selected.plan.rr,current:selected.option?.ltp??selected.current,stats:[['Fib 61.8%',fmt(fib618(selected))],['Underlying trigger',fmt(selected.trigger)],['HH / HL',`${fmt(selected.high.p)} / ${fmt(selected.low.p)}`],['Expiry',selected.option?.expiry??'Unavailable'],['Spread',`${fmt(selected.option?.spread)}%`],['Lot size',fmt(selected.option?.lotSize)],['Loss / lot',selected.option?.lotSize?fmt(selected.plan.risk*selected.option.lotSize):'Unavailable'],['Reward / lot',selected.option?.lotSize?fmt((selected.plan.target-selected.plan.entry)*selected.option.lotSize):'Unavailable'],['Charges / slippage','Unavailable']],invalidates:`Underlying at or below ${fmt(selected.invalidation)}, option premium at stop, illiquidity or stale data.`,candleAt:selected.confirmedAt??selected.updatedAt,filename:`HHHL-${selected.symbol}`,confirmationCharts:<div className="space-y-4"><HhhlChart row={selected}/><HhhlChart row={selected} option/></div>,analysisDetails:{summary:selected.optionStatus,breakdown:selected.components.map(x=>({label:x.label,points:`${x.value}/${x.max}`,note:x.reason})),sections:[{title:'Checks',items:selected.checks.map(x=>`${x.pass?'PASS':'FAIL'} ${x.label}: ${x.reason}`)},{title:'Data quality',items:selected.dataFlags}]}}}/>}
   <div className="text-xs space-y-1">{selected.checks.map(x=><p key={x.label}>{x.pass?'✓ PASS':'× FAIL'} {x.label} — {x.reason}</p>)}{selected.components.map(x=><p key={x.label}>{x.label}: {x.value}/{x.max} — {x.reason}</p>)}{selected.dataFlags.map(x=><p key={x}>{x}</p>)}</div></>;})()}</DialogContent></Dialog>
 </section>;
}
