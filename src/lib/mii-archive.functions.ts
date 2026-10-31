import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
export const getMarketArchive=createServerFn({method:'GET'}).inputValidator(i=>z.object({limit:z.number().int().min(1).max(250).default(20)}).parse(i)).handler(async({data})=>{
  const key=process.env['SUPABASE_PUBLISHABLE_KEY'],url=process.env['SUPABASE_URL'];
  if(!key||!url)throw new Error('Market archive unavailable.');
  const db=createClient<import('@/integrations/supabase/types').Database>(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>{const h=new Headers(init?.headers);if(key.startsWith('sb_')&&h.get('Authorization')===`Bearer ${key}`)h.delete('Authorization');h.set('apikey',key);return fetch(input,{...init,headers:h});}}});
  const out=await db.from('mii_exchange_daily').select('report_date,captured_at,cash,positions,indices,sources').order('report_date',{ascending:false}).limit(data.limit);
  if(out.error)throw new Error('Official session archive unavailable.');return out.data;
});