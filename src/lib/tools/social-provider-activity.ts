import { z } from "zod";
import type { AccountActivity, IdentityNode } from "@/features/identity-osint/types";
import { summarizeAccountActivity } from "./account-metrics";
import { canonicalAccountUrl } from "./identity-merge";
import { extractPublishedContacts } from "./contact-osint";
import { isNetworkError, pause } from "@/lib/http/network-retry";
import type { NodeLocationSignal, PublishedContact } from "@/features/identity-osint/types";

export interface SocialProviderConfig { apifyToken?: string; twitterApiKey?: string; apifyMaxChargeUsd?: number }
export interface SocialAccount { platform:"instagram"|"x"; handle:string; profileUrl:string }
export interface SocialProviderResult { status:"available"|"empty"|"unverified"; activity?:AccountActivity; contacts?:PublishedContact[]; location?:NodeLocationSignal[]; diagnostic:NonNullable<IdentityNode["activityStatus"]> }
interface Options { signal:AbortSignal; now:number; config:SocialProviderConfig; fetchImpl?:typeof fetch; cache?:boolean }
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const id=z.string().regex(/^[A-Za-z0-9]{1,80}$/);
const runSchema=z.object({data:z.object({id,status:z.string(),defaultDatasetId:id.optional()})});
const cache=new Map<string,{until:number;value:SocialProviderResult}>();

export function loadSocialProviderConfig(env:Record<string,string|undefined>=process.env): SocialProviderConfig {
  const secret=(value:string|undefined)=>value?.trim()&&!/^(?:your[-_]|placeholder|changeme)/i.test(value.trim())?value.trim():undefined;
  const cap=Number(env.APIFY_MAX_TOTAL_CHARGE_USD??"0.05");
  return {apifyToken:secret(env.APIFY_API_TOKEN)||secret(env.APIFY_TOKEN),twitterApiKey:secret(env.TWITTERAPI_IO_API_KEY)||secret(env.TWITTERAPI_IO_KEY),apifyMaxChargeUsd:Number.isFinite(cap)&&cap>0&&cap<=1?cap:0.05};
}


export function socialAccountFromUrl(raw:string): SocialAccount|null {
  try {
    const url=new URL(canonicalAccountUrl(raw));
    if(url.protocol!=="https:" || url.username || url.password || url.port || url.search || url.hash) return null;
    const handle=url.pathname.slice(1);
    if(url.hostname==="instagram.com" && /^[a-z0-9_](?:[a-z0-9_.]{0,28}[a-z0-9_])?$/i.test(handle) && !["p","reel","reels","stories","explore","accounts","direct","about"].includes(handle.toLowerCase())) return {platform:"instagram",handle,profileUrl:`https://www.instagram.com/${handle}/`};
    if(url.hostname==="x.com" && /^[a-z0-9_]{1,15}$/i.test(handle) && !["home","i","search","explore","settings","messages","intent","hashtag","login","signup"].includes(handle.toLowerCase())) return {platform:"x",handle,profileUrl:`https://x.com/${handle}`};
  } catch { /* Not an account URL. */ }
  return null;
}

class ProviderFailure extends Error {
  constructor(readonly reason:"auth"|"quota"|"transport"|"invalid") { super("Social provider unavailable"); }
}
async function boundedJson(response:Response):Promise<unknown> {
  if(!response.body) throw new ProviderFailure("invalid");
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try {while(true){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;if(size>2_000_000)throw new ProviderFailure("invalid");chunks.push(item.value);}}
  finally {await reader.cancel();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try {return JSON.parse(new TextDecoder().decode(bytes));}catch{throw new ProviderFailure("invalid");}
}

function jsonApi(fetchImpl:typeof fetch,host:"api.apify.com"|"api.twitterapi.io",headers:Record<string,string>) {
  return async(path:string,signal:AbortSignal,body?:object):Promise<unknown>=>{
    const url=new URL(path,`https://${host}`);
    if(url.origin!==`https://${host}` || url.username || url.password) throw new ProviderFailure("invalid");
    // A connection reset is retried: reads up to 3 attempts, a POST (run start/abort) at most twice.
    let response:Response;
    for(let attempt=1;;attempt++) {
      try {response=await fetchImpl(url.href,{method:body?"POST":"GET",headers:{Accept:"application/json",...headers,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,signal,redirect:"error",cache:"no-store"});break;}
      catch(error) {if(attempt>=(body?2:3)||!isNetworkError(error)||signal.aborted)throw error;await pause(300*attempt,signal);}
    }
    if(!response.ok) {await response.body?.cancel();throw new ProviderFailure([401,403].includes(response.status)?"auth":[402,429].includes(response.status)?"quota":"transport");}
    return boundedJson(response);
  };
}

async function twitterActivity(account:SocialAccount,options:Options):Promise<SocialProviderResult> {
  const api=jsonApi(options.fetchImpl??fetch,"api.twitterapi.io",{"X-API-Key":options.config.twitterApiKey!});
  const request=(path:string)=>api(path,AbortSignal.any([options.signal,AbortSignal.timeout(10000)]));
  const raw=z.object({status:z.enum(["success","error"]),msg:z.string().optional(),data:z.unknown().optional()}).parse(await request(`/twitter/user/info?${new URLSearchParams({userName:account.handle})}`));
  const provider="TwitterAPI.io / X" as const;
  if(raw.status==="error") {
    if(raw.msg?.trim().toLowerCase()==="user not found") return {status:"empty",diagnostic:{provider,status:"not_found",message:"TwitterAPI.io menyatakan akun tidak ditemukan."}};
    throw new ProviderFailure("transport");
  }
  const unavailable=z.object({unavailable:z.boolean().optional()}).parse(raw.data);
  if(unavailable.unavailable) return {status:"unverified",diagnostic:{provider,status:"limited",message:"Akun X tidak tersedia atau dibatasi; tidak disimpulkan sebagai akun bot atau profil kosong."}};
  const user=z.object({id:z.string().regex(/^\d{1,40}$/),userName:z.string(),createdAt:z.string().nullable().optional(),statusesCount:count.nullable().optional(),protected:z.boolean().optional(),description:z.string().max(5000).nullable().optional(),location:z.string().max(500).nullable().optional().catch(null)}).parse(raw.data);
  if(user.userName.toLowerCase()!==account.handle.toLowerCase()) throw new ProviderFailure("invalid");
  const timestamps=new Map<string,string>(),contents=new Map<string,string|undefined>();let cursor="",partial=false;
  const cursors=new Set<string>();
  if(!user.protected) {
    try {
      for(let page=0;page<3;page++) {
        const params=new URLSearchParams({userId:user.id,includeReplies:"true",...(cursor?{cursor}:{})});
        const output=z.object({status:z.literal("success"),data:z.object({tweets:z.array(z.object({id:z.string(),createdAt:z.string(),text:z.string().max(100000).nullable().optional(),isRetweet:z.boolean().optional(),retweeted_tweet:z.object({id:z.string().optional()}).nullable().optional(),author:z.object({id:z.string(),userName:z.string()})})).max(20)}),has_next_page:z.boolean(),next_cursor:z.string().max(4096)}).parse(await request(`/twitter/user/last_tweets?${params}`));
        for(const tweet of output.data.tweets) if(tweet.author.id===user.id&&tweet.author.userName.toLowerCase()===account.handle.toLowerCase()&&!tweet.isRetweet&&!tweet.retweeted_tweet?.id) {timestamps.set(tweet.id,tweet.createdAt);contents.set(tweet.id,tweet.text??undefined);}
        if(!output.has_next_page||!output.next_cursor||cursors.has(output.next_cursor))break;
        cursor=output.next_cursor;cursors.add(cursor);
      }
    }catch{partial=true;}
  }
  const activity=summarizeAccountActivity({source:provider,sourceUrl:account.profileUrl,createdAt:user.createdAt,totalPosts:user.statusesCount,timestamps:[...timestamps.values()],posts:[...timestamps].map(([id,timestamp])=>({timestamp,text:contents.get(id)})),limitations:["Maksimal 3 halaman (60 tweet) dari akun yang sama, termasuk balasan; retweet dan ID duplikat dikecualikan. Total statusesCount mengikuti definisi X dan tidak sama dengan ukuran sampel.",...(user.protected?["Akun privat; tidak mengambil tweet yang dilindungi."]:[]),...(partial?["Pengambilan tweet hanya parsial atau belum tersedia (kuota, akses, respons atau koneksi)."]:[])]},options.now);
  const place=user.location?.replace(/\s+/g," ").trim().slice(0,120);
  return {status:"available",activity,contacts:extractPublishedContacts([{field:"bio X",text:user.description}],account.profileUrl),location:place?[{kind:"profile_location",value:place,source:"X (lokasi profil)"}]:[],diagnostic:{provider,status:partial||user.protected?"limited":"ok",message:partial?"Profil X tersedia; sampel tweet parsial atau gagal diambil.":user.protected?"Profil X privat; riwayat posting tidak diambil.":"Metrik profil dan sampel tweet X diperoleh melalui TwitterAPI.io."}};
}

async function runActor(actor:"apify~instagram-profile-scraper"|"apify~instagram-post-scraper",input:object,limit:number,options:Options) {
  const api=jsonApi(options.fetchImpl??fetch,"api.apify.com",{Authorization:`Bearer ${options.config.apifyToken!}`});
  let runId:string|undefined,active=false;
  const request=(path:string,body?:object,timeout=10000)=>api(path,AbortSignal.any([options.signal,AbortSignal.timeout(timeout)]),body);
  try {
    const charge=options.config.apifyMaxChargeUsd??0.05;
    if(!Number.isFinite(charge)||charge<=0||charge>1)throw new ProviderFailure("invalid");
    const params=new URLSearchParams({timeout:"45",maxTotalChargeUsd:String(charge),maxItems:String(limit),restartOnError:"false"});
    let run=runSchema.parse(await request(`/v2/actors/${actor}/runs?${params}`,input)).data;
    // Apify spells the timeout status "TIMED-OUT"; a timed-out run still holds partial items.
    const ended=(status:string)=>["SUCCEEDED","FAILED","TIMED-OUT","ABORTED"].includes(status);
    runId=run.id;active=!ended(run.status);
    // Short polls within the same ~43 s budget: some networks reset a connection that stays silent for long.
    const until=Date.now()+43000;
    for(let poll=0;active&&poll<6&&Date.now()<until;poll++) {
      const wait=Math.max(1,Math.min(10,Math.floor((until-Date.now())/1000)));
      run=runSchema.parse(await request(`/v2/actor-runs/${runId}?waitForFinish=${wait}`,undefined,(wait+3)*1000)).data;active=!ended(run.status);
    }
    if(!["SUCCEEDED","TIMED-OUT"].includes(run.status)||!run.defaultDatasetId)throw new ProviderFailure("transport");
    const items=z.array(z.unknown()).max(limit).parse(await request(`/v2/datasets/${run.defaultDatasetId}/items?clean=true&format=json&limit=${limit}`));
    return {items,partial:run.status!=="SUCCEEDED"};
  } finally {
    if(runId&&active) await api(`/v2/actor-runs/${runId}/abort`,AbortSignal.timeout(2000),{}).catch(()=>undefined);
  }
}

/** businessAddress is an object on current Actor builds and a JSON string on older ones; only the city is read. */
const businessAddress=z.preprocess(value=>{if(typeof value!=="string")return value;try{return JSON.parse(value);}catch{return null;}},z.object({city_name:z.string().max(100).nullable().optional()}).passthrough().nullable().optional()).catch(null);

/**
 * Location the Instagram account publishes: the country Instagram shows under "About this account", the city of a
 * business address (street, postal code and coordinates are dropped: a home business lists a home) and the place
 * tags on the owner's own non-pinned posts, counted per tag. The ten most-used tags are kept.
 */
function instagramLocation(country:string|null|undefined,address:z.infer<typeof businessAddress>,tags:Map<string,string>):NodeLocationSignal[] {
  const out:NodeLocationSignal[]=[];
  const about=country?.replace(/\s+/g," ").trim().slice(0,100);
  if(about)out.push({kind:"platform_country",value:about,source:"Instagram (About)"});
  const city=address?.city_name?.replace(/\s+/g," ").trim().slice(0,100);
  if(city)out.push({kind:"business_address",value:city,city,source:"Instagram (alamat bisnis)"});
  const counts=new Map<string,number>();
  for(const tag of tags.values())counts.set(tag,(counts.get(tag)??0)+1);
  for(const [value,count] of [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,10))out.push({kind:"geotag",value,count,source:"Instagram (geotag posting)"});
  return out;
}

async function instagramActivity(account:SocialAccount,options:Options):Promise<SocialProviderResult> {
  const provider="Apify / Instagram" as const;
  const [profileRun,postRun]=await Promise.allSettled([
    runActor("apify~instagram-profile-scraper",{usernames:[account.handle],includeAboutSection:true},1,options),
    runActor("apify~instagram-post-scraper",{username:[account.handle],resultsLimit:50,skipPinnedPosts:true,dataDetailLevel:"basicData"},50,options),
  ]);
  if(profileRun.status!=="fulfilled")throw profileRun.reason;
  const rows=profileRun.value.items;
  const absent=rows.some(row=>{
    const result=z.object({username:z.string().optional(),inputUrl:z.string().optional(),error:z.string().optional()}).safeParse(row);
    return result.success&&result.data.error==="not_found"&&(result.data.username?.toLowerCase()===account.handle.toLowerCase()||result.data.inputUrl===account.profileUrl);
  });
  if(absent) return {status:"empty",diagnostic:{provider,status:"not_found",message:"Apify menyatakan profil Instagram tidak ditemukan."}};
  const text=z.string().max(5000).nullable().optional();
  const schema=z.object({id:z.string(),username:z.string(),postsCount:count.nullable().optional(),private:z.boolean().optional(),biography:text,businessEmail:text,publicEmail:text,businessPhoneNumber:text,publicPhoneNumber:text,about:z.object({date_joined:z.string().nullable().optional(),date_joined_as_timestamp:z.number().nullable().optional(),country:z.string().max(100).nullable().optional().catch(null)}).nullable().optional(),businessAddress:businessAddress,latestPosts:z.array(z.unknown()).max(100).optional()});
  const profile=rows.map(row=>schema.safeParse(row)).find(result=>result.success&&result.data.username.toLowerCase()===account.handle.toLowerCase());
  if(!profile?.success)throw new ProviderFailure("invalid");
  const user=profile.data;
  const posts=postRun.status==="fulfilled"?postRun.value.items:[];
  const timestamps=new Map<string,string>(),contents=new Map<string,string|undefined>();
  const postSchema=z.object({id:z.string(),ownerId:z.string().optional(),ownerUsername:z.string().optional(),timestamp:z.string().nullable().optional(),caption:z.string().max(100000).nullable().optional(),isPinned:z.boolean().optional(),locationName:z.string().max(200).nullable().optional().catch(null)});
  const tags=new Map<string,string>();
  if(!user.private) for(const raw of [...(user.latestPosts??[]),...posts]) {
    const parsed=postSchema.safeParse(raw);if(!parsed.success)continue;
    const post=parsed.data;
    if(!post.isPinned&&post.timestamp&&(post.ownerId===user.id||(!post.ownerId&&post.ownerUsername?.toLowerCase()===account.handle.toLowerCase()))){timestamps.set(post.id,post.timestamp);contents.set(post.id,post.caption??undefined);const tag=post.locationName?.replace(/\s+/g," ").trim();if(tag)tags.set(post.id,tag.slice(0,120));}
  }
  const about=user.about;let createdAt:string|null=null;
  if(about?.date_joined_as_timestamp&&about.date_joined_as_timestamp>0&&about.date_joined_as_timestamp<253402300800)createdAt=new Date(about.date_joined_as_timestamp*1000).toISOString();
  else if(about?.date_joined && /^(January|February|March|April|May|June|July|August|September|October|November|December) \d{4}$/i.test(about.date_joined)) {
    const parsed=Date.parse(`1 ${about.date_joined} 00:00:00 GMT`);if(Number.isFinite(parsed))createdAt=new Date(parsed).toISOString();
  }
  const partial=postRun.status!=="fulfilled"||postRun.value.partial||profileRun.value.partial;
  const activity=summarizeAccountActivity({source:provider,sourceUrl:account.profileUrl,createdAt,createdAtPrecision:"month",totalPosts:user.postsCount,timestamps:[...timestamps.values()].sort((a,b)=>Date.parse(b)-Date.parse(a)).slice(0,50),posts:[...timestamps].sort((a,b)=>Date.parse(b[1])-Date.parse(a[1])).slice(0,50).map(([id,timestamp])=>({timestamp,text:contents.get(id)})),limitations:[
    "Apify memakai Actor profil (About diaktifkan) dan Actor posting, maksimal 50 posting asli; pinned post, duplikat dan penulis lain dikecualikan. Data kontak, caption dan media tidak diteruskan ke AI.",
    "Tanggal bergabung Instagram biasanya presisi bulan, bukan hari yang pasti. About memerlukan dukungan paket Apify dan tidak selalu tersedia; tanggal posting pertama tidak dipakai sebagai tanggal pembuatan akun.",
    ...(user.private?["Profil privat; tidak mengambil posting yang dilindungi."]:[]),...(partial?["Sampel posting parsial karena batas waktu, kuota atau kegagalan Actor."]:[]),
  ]},options.now);
  // Only extracted email/phone values leave the adapter; the raw biography does not.
  const contacts=extractPublishedContacts([{field:"bio Instagram",text:user.biography},{field:"email bisnis Instagram",text:user.businessEmail??user.publicEmail},{field:"telepon bisnis Instagram",text:user.businessPhoneNumber??user.publicPhoneNumber}],account.profileUrl);
  return {status:"available",activity,contacts,location:instagramLocation(user.about?.country,user.businessAddress,tags),diagnostic:{provider,status:partial||user.private||!activity.createdAt?"limited":"ok",message:user.private?"Profil Instagram privat; riwayat posting tidak diambil.":!activity.createdAt?"Metrik Instagram tersedia, tetapi tanggal bergabung belum tersedia; skor menunggu data cukup.":partial?"Metrik Instagram tersedia dengan sampel parsial.":"Profil, tanggal bergabung dan waktu posting Instagram diperoleh melalui Apify."}};
}

export async function fetchSocialProviderActivity(account:SocialAccount,options:Options):Promise<SocialProviderResult> {
  const provider=account.platform==="instagram"?"Apify / Instagram" as const:"TwitterAPI.io / X" as const;
  const key=account.platform==="instagram"?options.config.apifyToken:options.config.twitterApiKey;
  if(!key) return {status:"unverified",diagnostic:{provider,status:"missing_key",message:account.platform==="instagram"?"APIFY_API_TOKEN belum dikonfigurasi di server; metrik Instagram belum tersedia.":"TWITTERAPI_IO_API_KEY belum dikonfigurasi di server; metrik X belum tersedia."}};
  for(const [key,item] of cache)if(item.until<=options.now)cache.delete(key);
  const cacheKey=`${account.platform}:${account.handle.toLowerCase()}`;
  const cached=options.cache?cache.get(cacheKey):undefined;
  if(cached) return structuredClone(cached.value);
  try {
    const result=await (account.platform==="instagram"?instagramActivity(account,options):twitterActivity(account,options));
    if(options.cache&&result.status==="available"&&result.diagnostic.status==="ok") {
      if(cache.size>=200)cache.delete(cache.keys().next().value!);
      cache.set(cacheKey,{until:options.now+300000,value:structuredClone(result)});
    }
    return result;
  } catch(error) {
    const message=error instanceof ProviderFailure&&error.reason==="auth"?"Key tidak diterima atau paket tidak mengizinkan akses.":error instanceof ProviderFailure&&error.reason==="quota"?"Kredit/kuota penyedia habis atau batas request tercapai.":"Data penyedia belum tersedia (waktu, koneksi, Actor atau format respons). Hasil penelusuran tetap dipertahankan.";
    return {status:"unverified",diagnostic:{provider,status:"unavailable",message}};
  }
}
