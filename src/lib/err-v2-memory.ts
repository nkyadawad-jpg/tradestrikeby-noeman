import type { RadarCandidate,RadarTransition } from './err-v2-engine';
const KEY='tradestrike-radar-v3-candidates',ALERTS='tradestrike-radar-v3-alerts';
export type RadarAlert={id:string;symbol:string;direction:string;t:number;stage:string;provisional:boolean};
const read=<T,>(key:string):T[]=>{try{return JSON.parse(localStorage.getItem(key)??'[]') as T[];}catch{return [];}};
export const readRadarMemory=()=>read<RadarCandidate>(KEY);
export const readRadarAlerts=()=>read<RadarAlert>(ALERTS);
export const deleteRadarMemory=(id:string)=>localStorage.setItem(KEY,JSON.stringify(readRadarMemory().filter(c=>c.id!==id)));
export const clearRadarAlerts=()=>localStorage.setItem(ALERTS,'[]');
/** Append-only event union. Rescans cannot rewrite original event times or create duplicate alerts. */
export function mergeRadarHistory(old:RadarTransition[],fresh:RadarTransition[]):RadarTransition[]{const ids=new Set(old.map(e=>e.id));return [...old,...fresh.filter(e=>!ids.has(e.id))].sort((a,b)=>a.t-b.t);}
export function saveRadarCandidates(candidates:RadarCandidate[],scanned:{symbol:string;tf:string}[]=[],now=Date.now()){
 const mem=readRadarMemory(),alerts=readRadarAlerts(),known=new Set(alerts.map(a=>a.id)),fresh:RadarAlert[]=[];
 for(const c of candidates){const prev=mem.find(v=>v.id===c.id),newEvents=prev&&c.provisional?c.events.filter(e=>e.stage!==prev.stage):c.events,history=mergeRadarHistory(prev?.events??[],newEvents),updated={...c,firstSeen:prev?.firstSeen??c.firstSeen,invalidation:prev?.invalidation??c.invalidation,trigger:prev?.trigger??c.trigger,events:history};if(prev)Object.assign(prev,updated);else mem.push(updated);
  for(const e of newEvents)if(!known.has(e.id)){fresh.push({id:e.id,symbol:c.symbol,direction:c.direction,t:e.t,stage:e.stage,provisional:e.provisional});known.add(e.id);}
 }
 for(const m of mem)if(m.provisional&&!['INVALIDATED','EXPIRED'].includes(m.stage)&&scanned.some(s=>s.symbol===m.symbol&&s.tf===m.tf)&&!candidates.some(c=>c.id===m.id)){
  const event:RadarTransition={id:`${m.id}|withdrawn`,t:now,stage:'INVALIDATED',score:m.score,provisional:true,note:'Developing event withdrawn on rescan; original provisional history retained'};m.stage='INVALIDATED';m.events=mergeRadarHistory(m.events,[event]);m.updated=now;
 }
 localStorage.setItem(KEY,JSON.stringify(mem));localStorage.setItem(ALERTS,JSON.stringify([...fresh,...alerts]));return fresh;
}
