import { createServerFn } from '@tanstack/react-start';
import { getCookie } from '@tanstack/react-start/server';
import { z } from 'zod';
import { radarConfigSchema,TF_MS,type RadarTf } from './err-v2-config';
import { radarAggregate,validateRadarData } from './err-v2-data';
import { runRadarEngine,type RadarCandidate,type DetectorEvent } from './err-v2-engine';
import { isFnoStock } from './fno-universe';
import type { Candle } from './indicators';
import { replayRadar,type RadarReplay } from './err-v2-replay';
export type RadarInstrument={symbol:string;kind:string;fy?:string;premium?:boolean};
export type RadarDiagnostic={symbol:string;kind:string;loaded:boolean;evaluated:boolean;stale:boolean;insufficient:boolean;issues:string[];bars:number;candidates:number;detectors:Record<string,number>;evidence:DetectorEvent[];error:boolean;dataTime:number|null};
export type RadarScanResult={symbol:string;kind:string;price:number;quoteTime:number|null;dataTime:number;stale:boolean;chart:Candle[];indicators:{t:number;rsi:number|null;hist:number|null}[];candidates:RadarCandidate[];replay:RadarReplay};
export const scanErr=createServerFn({method:'POST'})
 .inputValidator(i=>z.object({items:z.array(z.object({symbol:z.string().min(1).max(80),kind:z.string().max(30),fy:z.string().max(100).optional(),premium:z.boolean().optional()})).min(1).max(6),config:radarConfigSchema}).parse(i))
 .handler(async({data})=>{
  const f=await import('./fyers.server'),token=getCookie(f.TOKEN_COOKIE),results:RadarScanResult[]=[],diagnostics:RadarDiagnostic[]=[];
  const failure=(it:RadarInstrument,issue:string):RadarDiagnostic=>({symbol:it.symbol,kind:it.kind,loaded:false,evaluated:false,stale:false,insufficient:false,issues:[issue],bars:0,candidates:0,detectors:{},evidence:[],error:true,dataTime:null});
  if(!token)return {results,diagnostics:data.items.map(it=>failure(it,'Fyers not connected. Connect Fyers before scanning.')),error:'Fyers not connected — connect and sign in.'};
  const accessToken=token;
  const now=Date.now(),cfg=data.config;
  const fyOf=(it:RadarInstrument)=>it.fy??f.toFyersUnderlying(it.symbol);
  let quotes:Record<string,{lp:number;chp:number}>={};try{quotes=await f.fetchQuotes(token,data.items.map(fyOf));}catch{/* Candle price is clearly labelled when quote unavailable. */}
  // Cache only public market candles. Token is never stored; all reads still require the current broker session.
  async function get(tf:RadarTf,symbol:string):Promise<Candle[]>{
   const key=`${symbol}|${tf}`,cached=candleCache.get(key);if(cached&&now-cached.at<60000)return cached.c;
   const source=tf==='Daily'||tf==='Weekly'?'D':tf==='4H'||tf==='1H'?'60':tf==='15m'?'15':'5',sourceKey=`${symbol}|source:${source}`,sourceCached=candleCache.get(sourceKey);
   let candles:Candle[];
   if(sourceCached&&now-sourceCached.at<60000)candles=sourceCached.c;
   else {candles=source==='D'?await f.fetchDailyLong(accessToken,symbol,1080):await f.fetchCandles15(accessToken,symbol,source==='60'?100:30,source);candleCache.set(sourceKey,{at:now,c:candles});}
   if(tf==='Weekly')candles=radarAggregate(candles,'Weekly');else if(tf==='4H')candles=radarAggregate(candles,'4H');
   if(candleCache.size>300)candleCache.clear();candleCache.set(key,{at:now,c:candles});return candles;
  }
  for(const it of data.items){try{
   const fy=fyOf(it),kind=it.premium?'Option premium':it.kind==='Index'?'Index':isFnoStock(it.symbol)?'F&O':'Non-F&O';
   const raw=await get(cfg.detection,fy),check=validateRadarData(raw,cfg.detection,now,cfg.minHistory,cfg.processing),issues=[...check.issues];
   let context:Candle[]=[];if(cfg.methods.includes('mtf'))try{const h=validateRadarData(await get(cfg.context,fy),cfg.context,now,20,'closed');if(!h.stale&&!h.insufficient)context=h.candles;else issues.push('Context timeframe missing, stale or insufficient — not a discovery gate');}catch{issues.push('Context timeframe request failed — independent detectors still evaluated');}
   const last=check.candles.at(-1);
   if(check.insufficient||check.stale||!last){diagnostics.push({symbol:it.symbol,kind,loaded:raw.length>0,evaluated:false,stale:check.stale,insufficient:check.insufficient,issues,bars:check.candles.length,candidates:0,detectors:{},evidence:[],error:false,dataTime:last?.t??null});continue;}
   const engine=runRadarEngine(it.symbol,kind,check.candles,context,cfg,now),recent=engine.candidates.filter(c=>c.updated>=errRecentStart(check.candles,cfg.expiration));
   if(!recent.length)issues.push('No qualifying enabled momentum / price event under selected eligibility rules');
   const quote=quotes[fy];if(!quote)issues.push('Live quote unavailable — showing signal candle close');
   results.push({symbol:it.symbol,kind,price:quote?.lp??last.c,quoteTime:quote?now:null,dataTime:last.t,stale:false,chart:check.candles.slice(-80),indicators:engine.indicators,candidates:recent,replay:replayRadar(check.candles,context,cfg,now)});
   diagnostics.push({symbol:it.symbol,kind,loaded:true,evaluated:true,stale:false,insufficient:false,issues,bars:check.candles.length,candidates:recent.length,detectors:engine.detectors,evidence:engine.lastEvidence,error:false,dataTime:last.t});
  }catch(e){const message=e instanceof Error?e.message:'';const auth=/token|auth|-16|-15|-8/i.test(message);diagnostics.push(failure(it,auth?'Fyers session expired — reconnect Fyers.':'Data-feed / timeframe request or indicator calculation failed; no candidate invented.'));if(auth)return {results,diagnostics,error:'Fyers session expired — reconnect.'};}}
  return {results,diagnostics,error:null as string|null};
 });
const candleCache=new Map<string,{at:number;c:Candle[]}>();
function errRecentStart(c:Candle[],bars:number){return c[Math.max(0,c.length-bars-1)]?.t??0;}
export const radarOptionUniverse=createServerFn({method:'POST'})
 .inputValidator(i=>z.object({items:z.array(z.object({symbol:z.string().min(1).max(40),fy:z.string().max(80).optional()})).min(1).max(6),width:z.number().int().min(1).max(5).default(2),side:z.enum(['Both','Calls','Puts']).default('Both')}).parse(i))
 .handler(async({data})=>{const f=await import('./fyers.server'),token=getCookie(f.TOKEN_COOKIE),items:RadarInstrument[]=[],errors:string[]=[];
  if(!token)return {items,errors:['Fyers not connected — option chains unavailable.']};
  for(const it of data.items)try{const underlying=it.fy??f.toFyersUnderlying(it.symbol),chain=await f.fetchChain(token,underlying,data.width);if(!chain.rows.length){errors.push(`${it.symbol}: option chain unavailable`);continue;}for(const r of chain.rows){if(data.side==='Calls'&&r.type!=='CE'||data.side==='Puts'&&r.type!=='PE')continue;items.push({symbol:r.symbol,fy:r.symbol,kind:'Option premium',premium:true});}}catch{errors.push(`${it.symbol}: option chain unavailable for this instrument / session`);}return {items,errors};
 });
