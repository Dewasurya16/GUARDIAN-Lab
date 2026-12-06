import { timingSafeEqual } from "node:crypto";
import { handleTelegramUpdate } from "@/lib/telegram/bot";
export const runtime="nodejs";
export const maxDuration=60;
/** A 4096-character message (pasted email or configuration) with its entities stays well below this. */
const MAX_UPDATE_BYTES=65536;
export async function POST(request:Request) {
  const expected=process.env.TELEGRAM_WEBHOOK_SECRET;
  const provided=request.headers.get("x-telegram-bot-api-secret-token")??"";
  if(!expected||expected.length<32||Buffer.byteLength(provided)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(provided),Buffer.from(expected)))return Response.json({error:"Unauthorized"},{status:401});
  if(!request.body)return Response.json({error:"Invalid update"},{status:400});
  const reader=request.body.getReader();let bytes=0;const chunks:Uint8Array[]=[];
  try{
    while(true){const item=await reader.read();if(item.done)break;bytes+=item.value.byteLength;if(bytes>MAX_UPDATE_BYTES){await reader.cancel();return Response.json({error:"Too large"},{status:413});}chunks.push(item.value);}
    let raw:unknown;try{raw=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{return Response.json({error:"Invalid JSON"},{status:400});}
    await handleTelegramUpdate(raw);return Response.json({ok:true});
  }catch{return Response.json({error:"Telegram temporarily unavailable"},{status:503});}
}
