import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';
export const Route=createFileRoute('/api/public/market-intelligence-daily')({server:{handlers:{POST:async({request})=>{
  const failure=await authenticateCronRequest(request);if(failure)return failure;
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const {archiveMarketSession}=await import('@/lib/mii-archive.server');
  try{return Response.json(await archiveMarketSession(supabaseAdmin));}catch{return Response.json({saved:false,error:'Official source archive unavailable.'},{status:503});}
}}}});