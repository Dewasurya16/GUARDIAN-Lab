import { z } from "zod";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { telegramStore } from "@/lib/telegram/store";
import { appOrigin } from "@/lib/telegram/catalog";
import { telegramApi } from "@/lib/telegram/bot";
export const runtime="nodejs";

const PairBody=z.object({action:z.enum(["preview","confirm"]),code:z.string().trim().min(8).max(16)});
const noStore={"Cache-Control":"no-store"};

async function change(request:Request,revoke:boolean) {
  const origin=request.headers.get("origin")?.replace(/\/$/,"");
  let configuredOrigin="";
  try{configuredOrigin=appOrigin();}catch{}
  // Direct access (localhost or LAN IP): the Host header is the address the browser used. `next dev -H 0.0.0.0` makes request.url http://0.0.0.0.
  const url=new URL(request.url);
  const host=request.headers.get("host")?.trim().toLowerCase()??"";
  const requestOrigin=[url.origin,/^[a-z0-9.\-[\]:]+$/.test(host)?`${url.protocol}//${host}`:""];
  // Proxies/tunnels are accepted only over HTTPS.
  const forwardedProto=request.headers.get("x-forwarded-proto")?.split(",",1)[0]?.trim();
  const forwardedHost=request.headers.get("x-forwarded-host")?.split(",",1)[0]?.trim();
  const forwardedOrigin=forwardedProto==="https"&&forwardedHost?`https://${forwardedHost}`:"";
  if(forwardedHost&&forwardedProto!=="https")return Response.json({error:"Origin tidak sesuai."},{status:403});
  if(!origin||![configuredOrigin,...requestOrigin,forwardedOrigin].filter(Boolean).includes(origin.toLowerCase()))return Response.json({error:"Origin tidak sesuai."},{status:403});
  const check=await getCurrentAnalystSession();
  if(check.status!=="authenticated"||check.session.isSimulation)return Response.json({error:"Login dengan akun Supabase aktif diperlukan."},{status:401});
  const userId=check.session.userId;
  try{
    if(revoke){await telegramStore.revokeUser(userId);return Response.json({ok:true});}
    let body:unknown=null;
    try{const text=await request.text();body=text?JSON.parse(text):null;}catch{return Response.json({error:"Data tidak valid."},{status:422});}
    // Any other body (e.g. a forged userId) is ignored: the code is always bound to the session user.
    if(body&&typeof body==="object"&&"action" in body){
      // Bot-issued code (local login): preview shows who asked, confirm links that Telegram account.
      const parsed=PairBody.safeParse(body);
      if(!parsed.success)return Response.json({error:"Kode tidak valid."},{status:422});
      const result=parsed.data.action==="preview"?await telegramStore.previewPairing(parsed.data.code,userId):await telegramStore.claimPairing(parsed.data.code,userId);
      if(result.status==="locked")return Response.json({error:"Terlalu banyak kode salah. Tunggu 10 menit lalu minta kode baru dengan /login."},{status:429,headers:noStore});
      if(result.status==="invalid")return Response.json({error:"Kode tidak ditemukan atau kedaluwarsa. Kirim /login ke bot untuk kode baru."},{status:404,headers:noStore});
      if(result.status==="ok")return Response.json({telegramName:result.telegramName,expiresAt:result.expiresAt},{headers:noStore});
      // Tell the Telegram account it was linked, so an unexpected link is noticed immediately.
      await telegramApi("sendMessage",{chat_id:Number(result.telegramId),protect_content:true,
        text:"Akun Telegram ini sekarang terhubung ke akun GUARDIAN Lab. Sesi berlaku 24 jam. Kirim /menu untuk fitur keamanan.\nJika bukan Anda yang menghubungkan, kirim /logout dan laporkan ke Admin SOC."}).catch(()=>undefined);
      return Response.json({linked:true,telegramName:result.telegramName},{headers:noStore});
    }
    if(!process.env.TELEGRAM_BOT_TOKEN)throw new Error();
    appOrigin();
    const code=await telegramStore.issue(userId);
    return Response.json({code,expiresIn:600},{headers:noStore});
  }catch{return Response.json({error:"Konfigurasi bot, alamat HTTPS, atau penyimpanan belum siap."},{status:503});}
}
export const POST=(request:Request)=>change(request,false);
export const DELETE=(request:Request)=>change(request,true);
