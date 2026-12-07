import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { telegramStore } from "./store";
import type { AnalystRole } from "@/lib/db/database.types";
import { acceptsLongInput,appOrigin,featureGroups,featureKeyboard,featurePrompts,groupKeyboard,isComingSoon,isInstant,telegramFeatures,type FeatureId,type InstantFeatureId } from "./catalog";
import { executeTelegramFeature,executeTelegramQr,runTelegramIdentity } from "./executor";
import { fetchWithRetry } from "@/lib/http/network-retry";
import { decodeQrImage,MAX_QR_IMAGE_BYTES } from "./qr-image";
import { formatIdentitySummary,parseIdentityInput,renderIdentityGraphHtml,type TelegramIdentityRequest } from "./identity";
import type { IdentityReport } from "@/features/identity-osint/types";
import { routeTelegramMessage,type TelegramRoute } from "./ai";
import { COOLDOWN_REFUSAL,INJECTION_REFUSAL,STRIKE_LIMIT,assessInjection,sanitizeUserText } from "./guard";

/** Where a local user opens the app to confirm a bot-issued code. Shown as text only (Telegram rejects localhost buttons). */
export function localLoginUrl():string|null {
  for(const raw of [process.env.TELEGRAM_LOGIN_URL,process.env.TELEGRAM_LOCAL_URL,"http://localhost:3001"]){
    try{const url=new URL(raw??"");if(["http:","https:"].includes(url.protocol)&&!url.username&&!url.password)return new URL("/dashboard/telegram",url.origin).href;}catch{/* try next */}
  }
  return null;
}

function publicLoginUrl(): string | undefined {
  const configured = process.env.TELEGRAM_LOGIN_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" && !url.username && !url.password &&
          !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
        return url.href;
      }
    } catch { /* fall back to the application's Telegram page */ }
  }

  try {
    return new URL("/dashboard/telegram", appOrigin()).href;
  } catch {
    return undefined;
  }
}

const person=z.object({id:z.number().int().positive().safe(),is_bot:z.boolean().optional(),username:z.string().max(64).optional(),first_name:z.string().max(128).optional()});
const fileRef={file_id:z.string().min(1).max(256),file_size:z.number().int().nonnegative().optional()};
const message=z.object({message_id:z.number().int(),from:person.optional(),chat:z.object({id:z.number().int().safe(),type:z.string()}),text:z.string().max(4096).optional(),
  photo:z.array(z.object({...fileRef,width:z.number().int().optional(),height:z.number().int().optional()})).max(10).optional(),
  document:z.object({...fileRef,file_name:z.string().max(255).optional(),mime_type:z.string().max(128).optional()}).optional()});
export const Update=z.object({update_id:z.number().int().nonnegative(),message:message.optional(),callback_query:z.object({id:z.string().max(200),from:person,message:message.optional(),data:z.string().max(64).optional()}).optional()});
export async function telegramApi(method:"sendMessage"|"answerCallbackQuery",body:object) {
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token||!/^\d+:[A-Za-z0-9_-]+$/.test(token))throw new Error("Telegram not configured");
  try{
    const response=await fetch(`https://api.telegram.org/bot${token}/${method}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(10000),redirect:"error",cache:"no-store"});
    const data=await response.json();if(!response.ok||data.ok!==true)throw new Error();
  }catch{throw new Error("Telegram delivery failed");}
}
/** Multipart upload for the graph file; the bot API JSON helper cannot carry files. */
export async function telegramSendDocument(chatId:number,filename:string,content:string,caption:string) {
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token||!/^\d+:[A-Za-z0-9_-]+$/.test(token))throw new Error("Telegram not configured");
  const form=new FormData();
  form.set("chat_id",String(chatId));form.set("caption",caption.slice(0,1024));form.set("protect_content","true");
  form.set("document",new Blob([content],{type:"text/html"}),filename);
  try{
    const response=await fetch(`https://api.telegram.org/bot${token}/sendDocument`,{method:"POST",body:form,signal:AbortSignal.timeout(30000),redirect:"error",cache:"no-store"});
    const data=await response.json();if(!response.ok||data.ok!==true)throw new Error();
  }catch{throw new Error("Telegram delivery failed");}
}
/**
 * Downloads a file the user sent, up to `maxBytes`. Telegram returns a path under its own host only;
 * the token never leaves this function, and errors carry no response text.
 */
export async function telegramDownload(fileId:string,maxBytes:number):Promise<Uint8Array> {
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token||!/^\d+:[A-Za-z0-9_-]+$/.test(token))throw new Error("Telegram not configured");
  try{
    const info=await fetchWithRetry(fetch,`https://api.telegram.org/bot${token}/getFile`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({file_id:fileId}),signal:AbortSignal.timeout(10000),redirect:"error",cache:"no-store"});
    const data=await info.json() as {ok?:boolean;result?:{file_path?:unknown;file_size?:unknown}};
    const filePath=data.result?.file_path;
    if(!info.ok||data.ok!==true||typeof filePath!=="string"||!/^[\w./-]{1,256}$/.test(filePath)||filePath.includes(".."))throw new Error();
    if(typeof data.result?.file_size==="number"&&data.result.file_size>maxBytes)throw new Error();
    const response=await fetchWithRetry(fetch,`https://api.telegram.org/file/bot${token}/${filePath}`,{signal:AbortSignal.timeout(20000),redirect:"error",cache:"no-store"});
    if(!response.ok||!response.body)throw new Error();
    const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
    while(true){const item=await reader.read();if(item.done)break;total+=item.value.byteLength;if(total>maxBytes){await reader.cancel();throw new Error();}chunks.push(item.value);}
    const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    return bytes;
  }catch{throw new Error("Telegram download failed");}
}
/** Email and configuration files; the MCP tools accept at most 100,000 characters. */
export const MAX_TEXT_FILE_BYTES=100_000;
const TEXT_FILE=/\.(?:txt|text|conf|cfg|cnf|ini|inf|log|json|xml|ya?ml|config|eml|msg)$/i;
const IMAGE_FILE=/\.(?:png|jpe?g|webp|gif|bmp|tiff?)$/i;
/** UTF-8, or UTF-16 with a byte-order mark (Windows `secedit /export` writes UTF-16). Binary content is refused. */
export function readTextFile(bytes:Uint8Array):string|null {
  try{
    const text=bytes[0]===0xff&&bytes[1]===0xfe?new TextDecoder("utf-16le").decode(bytes.subarray(2))
      :bytes[0]===0xfe&&bytes[1]===0xff?new TextDecoder("utf-16be").decode(bytes.subarray(2))
      :new TextDecoder("utf-8").decode(bytes);
    return text.includes("\u0000")?null:text.replace(/^﻿/,"");
  }catch{return null;}
}
/** Identity analysis can take minutes (Maigret/Sherlock), longer than a webhook may wait: run it in the background. */
const identityJobs=new Set<string>();
export const IDENTITY_JOB_LIMIT=2,IDENTITY_JOB_TIMEOUT_MS=180_000;
async function activeUser(userId:string):Promise<boolean> {
  try{
    const admin=createSupabaseAdminClient();
    const {data:{user},error}=await admin.auth.admin.getUserById(userId);
    if(error||!user)return false;
    const {data,error:profileError}=await admin.from("user_profiles").select("is_active").eq("id",userId).maybeSingle();
    return !profileError&&data?.is_active===true;
  }catch{return false;}
}
/** The linked account's app role. Any lookup problem means the least-privileged role. */
async function linkedRole(userId:string):Promise<AnalystRole> {
  try{
    const {data,error}=await createSupabaseAdminClient().from("user_profiles").select("role").eq("id",userId).maybeSingle();
    return !error&&data?.role==="admin"?"admin":"soc_analyst";
  }catch{return "soc_analyst";}
}
interface Dependencies {store:typeof telegramStore;send:typeof telegramApi;active:typeof activeUser;route:typeof routeTelegramMessage;
  role?:typeof linkedRole;identity?:(input:TelegramIdentityRequest,userId:string,signal:AbortSignal)=>Promise<IdentityReport>;document?:typeof telegramSendDocument;
  download?:typeof telegramDownload;decodeQr?:typeof decodeQrImage}
const TELEGRAM_MESSAGE_LIMIT=4096;
export async function handleTelegramUpdate(raw:unknown,deps:Dependencies={store:telegramStore,send:telegramApi,active:activeUser,route:routeTelegramMessage}) {
  const parsed=Update.safeParse(raw);if(!parsed.success)return;
  const update=parsed.data,m=update.message??update.callback_query?.message;
  const from=update.callback_query?.from??m?.from;
  if(!m||!from||from.is_bot||m.chat.type!=="private"||m.chat.id!==from.id)return;
  const id=String(from.id);
  if(!await deps.store.accept(update.update_id,id))return;
  // Results quote suspicious links: no link previews (Telegram would fetch them), and never over the message limit.
  const send=(text:string,reply_markup?:object)=>deps.send("sendMessage",{chat_id:from.id,
    text:text.length>TELEGRAM_MESSAGE_LIMIT?`${text.slice(0,TELEGRAM_MESSAGE_LIMIT-1)}…`:text,
    protect_content:true,link_preview_options:{is_disabled:true},...(reply_markup?{reply_markup}:{})});
  /** A photo or file the user sent (never the bot's own message under a pressed button). */
  const upload=update.callback_query?null:(m.photo?.length?{kind:"photo" as const,file:m.photo[m.photo.length-1]!}:m.document?{kind:"document" as const,file:m.document}:null);
  const publicKeyboard={inline_keyboard:[...featureKeyboard([]).inline_keyboard,[{text:"Login untuk fitur keamanan",callback_data:"auth:login"}]]};
  const telegramName=(from.username?`@${from.username}`:from.first_name?.trim()||"Pengguna Telegram")+` (ID …${id.slice(-4)})`;
  /** Bot-issued code: confirmed on the (local) website by a signed-in user, who sees which Telegram account asked. */
  const sendLogin=async(notice="GuardianLabBot")=>{
    const publicUrl = publicLoginUrl();
    const pageUrl=publicUrl??localLoginUrl();
    let code:string;
    try{code=await deps.store.issuePairing(id,telegramName);}
    catch{await send(`${notice}\nKode login belum dapat dibuat. Coba lagi sebentar atau hubungi administrator.`);return;}
    await send([notice,"AI Assistant dapat digunakan tanpa login; langsung kirim pertanyaan atau /ai.","",
      `Kode login fitur keamanan: ${code.slice(0,4)}-${code.slice(4)}`,"Berlaku 5 menit, sekali pakai.","",
      `1. Buka GUARDIAN Lab${pageUrl?`: ${pageUrl}`:""}, login, lalu pilih Telegram Bot.`,
      "2. Masukkan kode di atas, periksa nama Telegram yang tampil, lalu klik Hubungkan.","",
      "Jangan bagikan kode ini dan jangan kirim kata sandi. Abaikan jika Anda tidak memintanya.",
      ...(publicUrl?["Alternatif: buat kode di aplikasi lalu kirim /login KODE di chat ini."]:[])].join("\n"),
      publicUrl?{inline_keyboard:[[{text:"Buka aplikasi untuk kode login",url:publicUrl}]]}:undefined);
  };
  /** Every AI call passes the injection guard; repeated attempts pause the AI for this Telegram account. */
  const askAi=async(input:string):Promise<TelegramRoute>=>{
    if(await deps.store.strikes(id)>=STRIKE_LIMIT)return {feature:null,reply:COOLDOWN_REFUSAL,ai:false,flagged:true};
    const clean=sanitizeUserText(input);
    if(assessInjection(clean).blocked){await deps.store.strike(id);return {feature:null,reply:INJECTION_REFUSAL,ai:false,flagged:true};}
    const choice=await deps.route(clean);
    if(choice.flagged){await deps.store.strike(id);return {...choice,feature:null};}
    return choice;
  };
  if(update.callback_query)await deps.send("answerCallbackQuery",{callback_query_id:update.callback_query.id});
  // Under a pressed button, m is the bot's own message: its text is never user input.
  const text=update.callback_query?"":m.text?.trim()??"";
  if(text==="/logout") {await deps.store.revoke(id);await send("Sesi fitur keamanan diputus. AI Assistant tetap dapat digunakan tanpa login. Kirim pertanyaan atau /ai.",publicKeyboard);return;}
  const code=/^\/(?:login|start)(?:@\w+)?\s+([A-Za-z0-9_-]{32})$/.exec(text)?.[1];
  if(code&&!await deps.store.redeem(code,id)){await sendLogin("Kode tidak valid, sudah dipakai atau kedaluwarsa. Buat kode baru dari aplikasi.");return;}
  const linked=await deps.store.get(id);
  const aiCommand=/^\/ai(?:@\w+)?(?:\s+([\s\S]+))?$/.exec(text);
  const aiChat=Boolean(aiCommand)||update.callback_query?.data==="chat:ai";
  if(!linked||!await deps.active(linked.userId)){
    if(linked)await deps.store.revoke(id);
    await deps.store.clearPending(id);
    if(/^\/login(?:@\w+)?(?:\s|$)/.test(text)||update.callback_query?.data==="auth:login"||update.callback_query?.data?.startsWith("feature:")||update.callback_query?.data?.startsWith("menu:")){
      await sendLogin();return;
    }
    if(/^\/start(?:@\w+)?(?:\s|$)/.test(text)||["/menu","/help"].includes(text)||update.callback_query?.data==="menu"||(aiChat&&!aiCommand?.[1])){
      await send("GuardianLabBot — AI Assistant siap tanpa login.\nLangsung kirim pertanyaan atau /ai pertanyaan.\n/login hanya diperlukan untuk fitur pemeriksaan keamanan.",publicKeyboard);return;
    }
    if(upload){await sendLogin("Pemeriksaan foto atau file memerlukan akun yang terhubung.");return;}
    if(!text||text.length>1500){await send("Kirim pesan teks maksimal 1500 karakter, atau /ai.",publicKeyboard);return;}
    const choice=await askAi(aiCommand?.[1]??text);
    await send(choice.reply??"Silakan kirim pertanyaan untuk AI Assistant.",publicKeyboard);
    if(choice.feature)await sendLogin("Fitur pemeriksaan keamanan memerlukan akun yang terhubung.");
    return;
  }
  if(aiChat){
    await deps.store.clearPending(id);
    if(!aiCommand?.[1]){
      await send("AI Assistant siap.\nKirim pertanyaan atau pesan Anda. /menu membuka pilihan fitur.",featureKeyboard());return;
    }
  }
  const group=update.callback_query?.data?.startsWith("menu:")?update.callback_query.data.slice(5):null;
  if(group&&group in featureGroups){
    await deps.store.clearPending(id);
    await send(featureGroups[group as keyof typeof featureGroups].prompt,groupKeyboard(group as keyof typeof featureGroups));return;
  }
  /** Validate, then run in the background and deliver the summary plus the graph file when done. */
  const startIdentity=async(textInput:string)=>{
    const parsedInput=parseIdentityInput(textInput);
    if(!parsedInput.ok){await deps.store.setPending(id,"osint_identity");await send(`${parsedInput.error}\n\n${featurePrompts.osint_identity}`,featureKeyboard(["osint_identity"]));return;}
    if(identityJobs.has(id)){await send("Analisis OSINT akun sebelumnya masih berjalan. Hasilnya akan dikirim otomatis; tunggu sebelum memulai yang baru.");return;}
    if(identityJobs.size>=IDENTITY_JOB_LIMIT){await send("Server sedang memproses analisis OSINT akun lain. Coba lagi dalam beberapa menit.",featureKeyboard(["osint_identity"]));return;}
    identityJobs.add(id);
    const input=parsedInput.input;
    await send(`Analisis dimulai: ${[input.target,input.email,input.phone].filter(Boolean).join(" + ")}.\nMencari akun, menelusuri email/nomor, cek laporan, dan menghitung skor. Hasil dikirim otomatis (±3 menit).`);
    const run=deps.identity??runTelegramIdentity,upload=deps.document??telegramSendDocument;
    void (async()=>{
      try{
        const report=await run(input,linked.userId,AbortSignal.timeout(IDENTITY_JOB_TIMEOUT_MS));
        await send(formatIdentitySummary(report,input),featureKeyboard(["osint_identity"]));
        try{await upload(from.id,`graph-osint-${new Date().toISOString().slice(0,10)}.html`,renderIdentityGraphHtml(report),"Graph gabungan username, email, dan nomor telepon. Buka file di browser.");}
        catch{await send("File graph belum dapat dikirim. Lihat graph lengkap di aplikasi web: OSINT → Akun Media Sosial, Email, Nomor Telepon.");}
      }catch{
        await send("Analisis OSINT akun belum dapat diselesaikan (batas waktu, jaringan, atau Maigret/Sherlock tidak tersedia). Coba lagi atau gunakan aplikasi web.",featureKeyboard(["osint_identity"])).catch(()=>undefined);
      }finally{identityJobs.delete(id);}
    })();
  };
  /** Tools run as the linked app account with its app role, so admin-only menus and the audit trail match the website. */
  const actor=async()=>({userId:linked.userId,role:await (deps.role??linkedRole)(linked.userId).catch(():AnalystRole=>"soc_analyst")});
  /** SOC reads run at once, without asking for input. */
  const runInstant=async(feature:InstantFeatureId,input:string,prefix="")=>{
    const result=await executeTelegramFeature(feature,input,await actor());
    await send(prefix+result,featureKeyboard([feature]));
  };
  /**
   * Photos and files go to the module that is waiting for input. Without one, a picture is read as a QR code
   * and an .eml file as an email. Malware files are refused: the web module hashes files in the browser so
   * samples never reach the server, and the bot keeps that promise.
   */
  const handleUpload=async(item:NonNullable<typeof upload>,pending:FeatureId|null)=>{
    const name=item.kind==="document"?item.file.file_name??"":"",mime=item.kind==="document"?item.file.mime_type??"":"";
    const isImage=item.kind==="photo"||mime.startsWith("image/")||IMAGE_FILE.test(name);
    const isEmail=/\.eml$/i.test(name)||mime==="message/rfc822";
    const feature:FeatureId|null=pending??(isImage?"qr":isEmail?"phishing":null);
    const download=deps.download??telegramDownload;
    if(feature==="malware"){await send(`Bot tidak menerima file untuk Malware & File Scan. Kirim SHA-256 file tersebut.\n\n${featurePrompts.malware}`,featureKeyboard(["malware"]));return;}
    if(feature!=="qr"&&feature!=="phishing"&&feature!=="hardening"){
      await send("Foto atau file diterima. Modul yang menerima file:\n• foto/gambar QR → QR Phising & QRIS\n• file .eml atau .txt email → Phising & Email Detector\n• file konfigurasi → OS Hardening Audit\nPilih modulnya lalu kirim ulang.",featureKeyboard(["phishing","qr","hardening"]));
      return;
    }
    if(feature==="qr"){
      if(!isImage){await send("Untuk QR, kirim foto atau gambar (JPG, PNG, WebP), atau tempel isi QR sebagai teks.",featureKeyboard(["qr"]));return;}
      if((item.file.file_size??0)>MAX_QR_IMAGE_BYTES){await send("Gambar terlalu besar (maks. 5 MB). Kirim sebagai foto biasa.",featureKeyboard(["qr"]));return;}
      await deps.store.clearPending(id);
      let codes:string[];
      try{codes=await (deps.decodeQr??decodeQrImage)(await download(item.file.file_id,MAX_QR_IMAGE_BYTES));}
      catch{await send("Gambar belum dapat dibaca. Kirim ulang sebagai foto (JPG/PNG), atau tempel isi QR sebagai teks.",featureKeyboard(["qr"]));return;}
      if(!codes.length){await send("Tidak ada kode QR yang terbaca. Foto lebih dekat dan terang dengan seluruh kotak QR terlihat, atau tempel isi QR sebagai teks.",featureKeyboard(["qr"]));return;}
      await send(await executeTelegramQr(codes,await actor()),featureKeyboard(["qr"]));return;
    }
    if(isImage||!(TEXT_FILE.test(name)||mime.startsWith("text/")||isEmail)){
      await send(feature==="phishing"?"Untuk email, kirim file .eml atau .txt, atau tempel isi email.":"Kirim file teks konfigurasi (.txt, .conf, .cfg, .inf), atau tempel isinya.",featureKeyboard([feature]));return;
    }
    if((item.file.file_size??0)>MAX_TEXT_FILE_BYTES){await send("File terlalu besar (maks. 100 KB).",featureKeyboard([feature]));return;}
    await deps.store.clearPending(id);
    let content:string|null=null;
    try{content=readTextFile(await download(item.file.file_id,MAX_TEXT_FILE_BYTES));}catch{/* answered below */}
    if(!content?.trim()){await send("File belum dapat dibaca sebagai teks (maks. 100 KB, UTF-8 atau UTF-16). Coba kirim ulang atau tempel isinya.",featureKeyboard([feature]));return;}
    await send(await executeTelegramFeature(feature,content,await actor()),featureKeyboard([feature]));
  };
  const callbackFeature=update.callback_query?.data?.startsWith("feature:")?update.callback_query.data.slice(8) as FeatureId:null;
  if(callbackFeature&&telegramFeatures.some(f=>f.id===callbackFeature)){
    if(isInstant(callbackFeature)){
      await deps.store.clearPending(id);await runInstant(callbackFeature,"");
    }else if(isComingSoon(callbackFeature)){
      await deps.store.clearPending(id);await send(featurePrompts[callbackFeature],featureKeyboard());
    }else{
      await deps.store.setPending(id,callbackFeature);await send(featurePrompts[callbackFeature],featureKeyboard([callbackFeature]));
    }
    return;
  }
  if(code||/^\/login(?:@\w+)?$/.test(text)||["/start","/menu","/help"].includes(text)||["menu","auth:login"].includes(update.callback_query?.data??"")){
    await deps.store.clearPending(id);
    await send("GuardianLabBot — AI Assistant siap.\nPilih AI Assistant, kirim /ai, atau langsung tulis pertanyaan Anda. Pilih modul di bawah untuk pemeriksaan keamanan; foto QR dan file .eml atau konfigurasi juga bisa langsung dikirim. /logout memutus sesi bot (berlaku 24 jam).",featureKeyboard());return;
  }
  // A button from an older menu (e.g. a module that was renamed or removed): never treat the bot's own message as input.
  if(update.callback_query){await deps.store.clearPending(id);await send("Tombol itu dari menu lama. Pilih dari menu terbaru:",featureKeyboard());return;}
  const pendingId=await deps.store.getPending(id);
  const pending=pendingId&&telegramFeatures.some(f=>f.id===pendingId)?pendingId as FeatureId:null;
  if(upload){await handleUpload(upload,pending);return;}
  const limit=pending&&acceptsLongInput(pending)&&!aiCommand?TELEGRAM_MESSAGE_LIMIT:1500;
  if(!text||text.length>limit){await send(`Kirim pesan teks maksimal ${limit} karakter, atau /menu.`);return;}
  if(pending){
    const feature=pending;
    await deps.store.clearPending(id);
    if(feature==="osint_identity"){await startIdentity(text);return;}
    if(isInstant(feature)){await runInstant(feature,text);return;}
    const result=await executeTelegramFeature(feature,text,await actor());await send(result,featureKeyboard([feature]));return;
  }
  const choice=await askAi(aiCommand?.[1]??text);
  // Revalidate after AI call so a concurrent unlink/deactivation takes effect.
  const current=await deps.store.get(id);
  if(!current||current.userId!==linked.userId||!await deps.active(current.userId))return;
  if(!choice.feature){await send(choice.reply??"Silakan pilih fitur dari /menu.",featureKeyboard());return;}
  const {id:featureId,label}=telegramFeatures.find(f=>f.id===choice.feature)!;
  const suggested=`${choice.ai?"AI menyarankan":"Menu yang sesuai"}: ${label}.\n`;
  if(isInstant(featureId)){await runInstant(featureId,"",suggested);return;}
  if(isComingSoon(featureId)){await send(`${choice.reply?choice.reply+"\n\n":""}${featurePrompts[featureId]}`,featureKeyboard());return;}
  await deps.store.setPending(id,featureId);await send(`${choice.reply?choice.reply+"\n\n":""}${suggested}${featurePrompts[featureId]}`,featureKeyboard([featureId]));
}
