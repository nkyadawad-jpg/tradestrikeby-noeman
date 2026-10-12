import { getCookie } from '@tanstack/react-start/server';
import { FYERS_API, TOKEN_COOKIE, fyersCreds } from './fyers.server';
/** Identity is obtained from Fyers, never from a client-sent account ID. */
export async function hhhlAccount() {
  const token=getCookie(TOKEN_COOKIE); if(!token)throw new Error('Connect Fyers to access your private HH:HL history.');
  const {appId}=fyersCreds(); const response=await fetch(`${FYERS_API}/api/v3/profile`,{headers:{Authorization:`${appId}:${token}`}});
  const data=await response.json() as {s?:string;data?:{fy_id?:string}};
  if(!response.ok||data.s!=='ok'||!data.data?.fy_id)throw new Error('Fyers session expired — reconnect Fyers.');
  const key=data.data.fy_id;
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  return {key,db:supabaseAdmin};
}
