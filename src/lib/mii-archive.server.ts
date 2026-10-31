import { miCashData, miIndexData, miPositionData } from './mii-sources.server';
export async function archiveMarketSession(db:import('@supabase/supabase-js').SupabaseClient) {
  const [cash,indices]=await Promise.all([miCashData(),miIndexData()]);
  const dateString=cash.rows[0]?.date;
  if(!dateString)return {saved:false,reason:'No officially reported cash session returned.'};
  const d=new Date(dateString);if(!Number.isFinite(d.getTime()))return {saved:false,reason:'Invalid source reporting date.'};
  const date=d.toISOString().slice(0,10),positions=await miPositionData(date);
  const out=await db.from('mii_exchange_daily').upsert({report_date:date,captured_at:new Date().toISOString(),cash:cash.rows,positions:positions.rows,indices:indices.rows,sources:{cash:cash.source,positions:positions.source,indices:indices.source}});
  if(out.error)throw new Error('Official market archive could not be written.');
  return {saved:true,date,cashRows:cash.rows.length,positionRows:positions.rows.length};
}