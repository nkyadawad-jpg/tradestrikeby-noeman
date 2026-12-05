import { createServerFn } from '@tanstack/react-start';
import { getCookie } from '@tanstack/react-start/server';
import { z } from 'zod';
import { scanHhhl, hhhlPremiumPlan, validateHhhl, type HhhlSetup, type PremiumPlan } from './hhhl-scan';
import { isFnoStock } from './fno-universe';
import { HP_INDEX_CODES } from './hp.functions';
const INDEX_SET=new Set<string>(HP_INDEX_CODES);
const OPTION_INDICES=new Set(['NIFTY','BANKNIFTY','FINNIFTY','MIDCPNIFTY','SENSEX']);
const config=z.object({pivot:z.number().int().min(2).max(8),tolerance:z.number().min(.1).max(10),maxAge:z.number().int().min(5).max(100),primaryRR:z.union([z.literal(4),z.literal(5)]),secondRR:z.number().min(1).max(6),confirmation:z.enum(['rejection','engulfing','breakout','any']),requireVolume:z.boolean(),volumeMult:z.number().min(.1).max(10),strike:z.enum(['ATM','ITM1','ITM2']),maxSpread:z.number().min(.1).max(20),minVolume:z.number().min(0).max(1e9),minOI:z.number().min(0).max(1e9),maxPremium:z.number().min(1).max(1e6),minDte:z.number().min(0).max(30)});
export type HhhlRow=HhhlSetup & {category:'F&O'|'Non-F&O'|'Index';option:{symbol:string;strike:number;expiry:string;ltp:number;bid:number;ask:number;spread:number|null;volume:number;oi:number|null;lotSize:number|null;candles:import('./indicators').Candle[]}|null;plan:PremiumPlan|null;optionStatus:string;dataFlags:string[];outcome:string;mode?:'option'|'underlying';side?:'CE'|'PE';moneyness?:string;peers?:number};
const args=z.object({symbols:z.array(z.string().regex(/^[A-Z0-9&._-]{1,25}$/)).min(1).max(3),tf:z.enum(['15','60']),config});
export const scanHhhlMarket=createServerFn({method:'POST'}).inputValidator(i=>args.parse(i)).handler(async({data})=>{
  const f=await import('./fyers.server');const token=getCookie(f.TOKEN_COOKIE);const rows:HhhlRow[]=[],missing:{symbol:string;reason:string}[]=[];
  if(!token)return {rows,missing,error:'Fyers not connected — reconnect using your existing Fyers login.'};
  const now=Date.now(), duration=Number(data.tf)*60000;
  for(const symbol of data.symbols)try{
    const candles=(await f.fetchCandles15(token,f.toFyersUnderlying(symbol),70,data.tf)).filter(x=>x.t+duration<=now);
    const last=candles[candles.length-1];if(!last||candles.length<50){missing.push({symbol,reason:'Insufficient completed candle history'});continue;}
    // Most recent business session close; avoids treating weekends and pre-open as delayed data.
    const ist=new Date(now+19800000);let expected=Date.UTC(ist.getUTCFullYear(),ist.getUTCMonth(),ist.getUTCDate(),15,30)-19800000;
    if(now<expected)expected-=86400000;while([0,6].includes(new Date(expected+19800000).getUTCDay()))expected-=86400000;
    const stale=last.t+duration<expected-86400000;
    const setups=scanHhhl(symbol,data.tf,candles,data.config);
    if(!setups.length){missing.push({symbol,reason:'No valid confirmed HH + HL impulse anchors'});continue;}
    for(const setup of setups){
      const isIndex=INDEX_SET.has(symbol), optionEligible=isIndex?OPTION_INDICES.has(symbol):isFnoStock(symbol);
      const row:HhhlRow={...setup,category:isIndex?'Index':isFnoStock(symbol)?'F&O':'Non-F&O',option:null,plan:null,optionStatus:'OPTION RISK PLAN UNAVAILABLE',dataFlags:stale?['Stale candle history — no actionable entry']:[],outcome:'Not observed'};
      if(stale){row.optionStatus='DATA STALE — NOT ACTIONABLE';rows.push(row);continue;}
      if(!optionEligible){row.optionStatus=isIndex?'UNDERLYING INDEX SETUP — NO OPTION CONTRACT (index not in options trading)':'UNDERLYING SETUP VALID — OPTION CONTRACT NOT ELIGIBLE (Non-F&O)';rows.push(row);continue;}
      if(setup.stage==='SETUP INVALIDATED'||setup.stage==='SETUP EXPIRED'){row.optionStatus='Inactive underlying setup';rows.push(row);continue;}
      try{
        const chain=await f.fetchChain(token,f.toFyersUnderlying(symbol),5),calls=chain.rows.filter(x=>x.type==='CE');
        const strikes=[...new Set(calls.map(x=>x.strike))].sort((a,b)=>a-b);
        const atm=strikes.reduce<number|null>((p,x)=>p==null||Math.abs(x-chain.spot)<Math.abs(p-chain.spot)?x:p,null);
        const itm=strikes.filter(x=>x<chain.spot).reverse();const strike=data.config.strike==='ATM'?atm:itm[data.config.strike==='ITM1'?0:1];
        const contract=calls.find(x=>x.strike===strike);const expiry=chain.expiries[0];const dte=expiry? (Number(expiry.ts)*1000-now)/86400000:null;
        if(!contract){row.optionStatus='Selected ATM/ITM call unavailable; no substitute selected';rows.push(row);continue;}
        const spread=contract.bid>0&&contract.ask>=contract.bid?(contract.ask-contract.bid)/((contract.ask+contract.bid)/2)*100:null;
        const liquid=spread!=null && spread<=data.config.maxSpread && contract.volume>=data.config.minVolume && contract.oi!=null && contract.oi>=data.config.minOI && contract.ltp>0 && contract.ltp<=data.config.maxPremium && dte!=null && Number.isFinite(dte) && dte>=data.config.minDte;
        const optionCandles=(await f.fetchCandles15(token,contract.symbol,20,data.tf)).filter(x=>x.t+duration<=now);
        const { hhhlLot } = await import('./hhhl-contract.server');
        const lotSize = await hhhlLot(contract.symbol).catch(() => null);
        row.option={symbol:contract.symbol,strike:contract.strike,expiry:expiry?.label??'Unavailable',ltp:contract.ltp,bid:contract.bid,ask:contract.ask,spread,volume:contract.volume,oi:contract.oi,lotSize,candles:optionCandles};
        const optionLast=optionCandles[optionCandles.length-1];
        if(!liquid){row.optionStatus='UNDERLYING SETUP VALID — OPTION CONTRACT NOT ELIGIBLE (spread, volume, OI, premium or expiry)';}
        else if(!optionLast||optionLast.t+duration<expected-86400000){row.optionStatus='OPTION RISK PLAN UNAVAILABLE — stale option candles';}
        else if(setup.touchAt){
          row.plan=hhhlPremiumPlan(optionCandles,setup.touchAt,setup.entryType==='FIRST ENTRY'?data.config.primaryRR:data.config.secondRR);
          row.optionStatus=row.plan?'Eligible Call — conditional premium breakout plan':'OPTION RISK PLAN UNAVAILABLE — inadequate premium risk anchors';
          if(row.plan && (contract.ltp<=row.plan.stop||contract.ltp>=row.plan.target)){row.outcome=contract.ltp<=row.plan.stop?'Current premium below planned stop':'Current premium above projected target';row.plan=null;row.optionStatus='OPTION ENTRY NO LONGER VALID — fresh plan required';}
          if(row.plan){const comp=row.components.find(x=>x.label==='Option liquidity + risk');if(comp){comp.value=10;comp.reason='Selected contract passes spread/volume/OI/expiry and completed-premium risk checks.';}row.score+=10;}
        }else row.optionStatus='Eligible Call — awaiting underlying zone touch before premium risk anchors';
        row.dataFlags.push('Lot size, charges and slippage unavailable; per-lot sizing withheld. Chain snapshot fetched now; provider quote timestamp unavailable.');
      }catch(e){row.optionStatus='Option data unavailable';row.dataFlags.push(e instanceof Error?e.message:'Option request failed');}
      rows.push(row);
    }
  }catch(e){const reason=e instanceof Error?e.message:'Data unavailable';if(/token|auth|-16\b|-15\b|401|403/i.test(reason))return {rows,missing,error:'Fyers session expired — reconnect Fyers.'};missing.push({symbol,reason});}
  return {rows,missing,error:null as string|null};
});
export const HHHL_OPTION_INDICES=['NIFTY','BANKNIFTY','FINNIFTY','MIDCPNIFTY','SENSEX'] as const;
/** Option-chart mode: runs the same HH:HL engine directly on each nearby CE/PE premium chart. */
export const scanHhhlOptions=createServerFn({method:'POST'}).inputValidator(i=>z.object({symbol:z.string().regex(/^[A-Z0-9&._-]{1,25}$/),tf:z.enum(['15','60']),width:z.number().int().min(1).max(5),side:z.enum(['both','CE','PE']),config}).parse(i)).handler(async({data})=>{
  const f=await import('./fyers.server');const token=getCookie(f.TOKEN_COOKIE);const rows:HhhlRow[]=[],missing:{symbol:string;reason:string}[]=[];
  if(!token)return {rows,missing,error:'Fyers not connected — reconnect using your existing Fyers login.'};
  const symbol=data.symbol,isIndex=INDEX_SET.has(symbol);
  if(isIndex?!OPTION_INDICES.has(symbol):!isFnoStock(symbol))return {rows,missing:[{symbol,reason:'Not in options trading'}],error:null as string|null};
  const now=Date.now(),duration=Number(data.tf)*60000;
  try{
    const chain=await f.fetchChain(token,f.toFyersUnderlying(symbol),data.width+1);const expiry=chain.expiries[0];const dte=expiry?(Number(expiry.ts)*1000-now)/86400000:null;
    const strikes=[...new Set(chain.rows.map(x=>x.strike))].sort((a,b)=>a-b);
    const atmIdx=strikes.reduce((p,x,i)=>Math.abs(x-chain.spot)<Math.abs((strikes[p]??Infinity)-chain.spot)?i:p,0);
    const near=strikes.slice(Math.max(0,atmIdx-data.width),atmIdx+data.width+1);
    const contracts=chain.rows.filter(x=>near.includes(x.strike)&&(data.side==='both'||x.type===data.side));
    const { hhhlLot } = await import('./hhhl-contract.server');
    for(const contract of contracts){
      try{
        const candles=(await f.fetchCandles15(token,contract.symbol,data.tf==='60'?30:12,data.tf)).filter(x=>x.t+duration<=now);
        const setups=scanHhhl(symbol,data.tf,candles,data.config).filter(s=>s.stage!=='SETUP INVALIDATED'&&s.stage!=='SETUP EXPIRED');
        const setup=setups[setups.length-1];if(!setup)continue;
        const steps=(contract.strike-strikes[atmIdx]!)/(Math.abs((strikes[1]??0)-(strikes[0]??0))||1);
        const moneyness=steps===0?'ATM':(contract.type==='CE'?steps>0:steps<0)?`OTM${Math.abs(Math.round(steps))}`:`ITM${Math.abs(Math.round(steps))}`;
        const spread=contract.bid>0&&contract.ask>=contract.bid?(contract.ask-contract.bid)/((contract.ask+contract.bid)/2)*100:null;
        const liquid=spread!=null&&spread<=data.config.maxSpread&&contract.volume>=data.config.minVolume&&contract.oi!=null&&contract.oi>=data.config.minOI&&contract.ltp>0&&contract.ltp<=data.config.maxPremium&&dte!=null&&dte>=data.config.minDte;
        const lotSize=await hhhlLot(contract.symbol).catch(()=>null);
        const row:HhhlRow={...setup,id:`OPT:${contract.symbol}:${data.tf}:${setup.low.t}:${setup.high.t}`,category:isIndex?'Index':'F&O',option:{symbol:contract.symbol,strike:contract.strike,expiry:expiry?.label??'Unavailable',ltp:contract.ltp,bid:contract.bid,ask:contract.ask,spread,volume:contract.volume,oi:contract.oi,lotSize,candles},plan:null,optionStatus:'',dataFlags:['Pattern measured on the option premium chart itself.'],outcome:'Not observed',mode:'option',side:contract.type as 'CE'|'PE',moneyness,peers:0};
        const rr=setup.entryType==='FIRST ENTRY'?data.config.primaryRR:data.config.secondRR,risk=setup.trigger-setup.invalidation;
        if(risk>0&&risk/setup.trigger<=.6)row.plan={entry:setup.trigger,stop:setup.invalidation,target:setup.trigger+rr*risk,risk,rr,candleAt:setup.updatedAt,method:'Premium HH:HL: trigger = confirmation/touch candle high on the option chart, stop = impulse low premium, target = entry + RR × risk.'};
        if(row.plan&&(contract.ltp<=row.plan.stop||contract.ltp>=row.plan.target)){row.outcome=contract.ltp<=row.plan.stop?'Premium below stop':'Premium above target';row.plan=null;}
        row.optionStatus=`${contract.type==='CE'?'Call':'Put'} ${moneyness} premium chart · ${liquid?'liquid':'liquidity check failed'}${row.plan?'':' · no active plan'}`;
        if(liquid&&row.plan){const comp=row.components.find(x=>x.label==='Option liquidity + risk');if(comp){comp.value=10;comp.reason='Contract passes spread/volume/OI/expiry checks with a valid premium risk plan.';}row.score+=10;}
        rows.push(row);
      }catch(e){missing.push({symbol:contract.symbol,reason:e instanceof Error?e.message:'Option candles unavailable'});}
    }
    for(const r of rows)r.peers=rows.filter(x=>x.side===r.side&&x.stage===r.stage).length-1;
    if(!rows.length)missing.push({symbol,reason:`No HH:HL pattern on ${contracts.length} nearby option charts`});
  }catch(e){const reason=e instanceof Error?e.message:'Data unavailable';if(/token|auth|-16\b|-15\b|401|403/i.test(reason))return {rows,missing,error:'Fyers session expired — reconnect Fyers.'};missing.push({symbol,reason});}
  return {rows,missing,error:null as string|null};
});
export const hhhlHistory=createServerFn({method:'POST'}).inputValidator(i=>z.object({action:z.enum(['read','delete']),id:z.string().max(150).optional()}).parse(i)).handler(async({data})=>{
  const {hhhlAccount}=await import('./hhhl-account.server');const {key,db}=await hhhlAccount();
  if(data.action==='delete'){if(!data.id)throw new Error('Choose a setup to delete');const r=await db.from('hhhl_history').delete().eq('owner_key',key).eq('setup_id',data.id);if(r.error)throw new Error('History deletion failed');return [];}
  const r=await db.from('hhhl_history').select('snapshot,events').eq('owner_key',key).order('updated_at',{ascending:false}).limit(1000);if(r.error)throw new Error('History unavailable');return r.data;
});
export const saveHhhlHistory=createServerFn({method:'POST'}).inputValidator(i=>z.object({rows:z.array(z.object({id:z.string().max(150),stage:z.string().max(100)}).passthrough()).max(30)}).parse(i)).handler(async({data})=>{
  const {hhhlAccount}=await import('./hhhl-account.server');const {key,db}=await hhhlAccount();
  for(const row of data.rows){const old=await db.from('hhhl_history').select('snapshot,events').eq('owner_key',key).eq('setup_id',row.id).maybeSingle();if(old.error)throw new Error('History read failed');
    const prior=old.data?.snapshot as unknown as HhhlRow|undefined;const terminal=prior&&['SETUP INVALIDATED','SETUP EXPIRED'].includes(prior.stage);
    const snapshot=terminal?{...row,stage:prior.stage}:row;const events:unknown[]=Array.isArray(old.data?.events)?[...old.data.events]:[];
    if(!prior||prior.stage!==snapshot.stage)events.push({at:Date.now(),stage:snapshot.stage,symbol:row['symbol'],tf:row['tf'],price:row['current'],fib:row['fib'],option:row['option'],plan:row['plan']});
    const result=await db.from('hhhl_history').upsert({owner_key:key,setup_id:row.id,snapshot:snapshot as unknown as NonNullable<import('@/integrations/supabase/types').Json>,events:events as NonNullable<import('@/integrations/supabase/types').Json>,updated_at:new Date().toISOString()});if(result.error)throw new Error('History save failed');
  }return {ok:true};
});
export const hhhlValidation=createServerFn({method:'POST'}).inputValidator(i=>z.object({symbol:z.string().regex(/^[A-Z0-9&._-]{1,25}$/),tf:z.enum(['15','60']),config}).parse(i)).handler(async({data})=>{
  const f=await import('./fyers.server');const token=getCookie(f.TOKEN_COOKIE);if(!token)throw new Error('Connect Fyers for historical validation');
  const c=(await f.fetchCandles15(token,f.toFyersUnderlying(data.symbol),70,data.tf)).filter(x=>x.t+Number(data.tf)*60000<=Date.now()).slice(-400);
  return validateHhhl(c,data.tf,data.config);
});
