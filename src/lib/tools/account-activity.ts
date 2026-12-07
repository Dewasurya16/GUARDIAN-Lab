import { z } from "zod";
import type { AccountActivity, IdentityNode, IdentityReport, NodeLocationSignal, PublishedContact } from "@/features/identity-osint/types";
import { canonicalAccountUrl } from "./identity-merge";
import { extractContactsFromHtml, extractPublishedContacts, isInternalEmailDomain } from "./contact-osint";
import { publicAccountUrl, requestPublicAccount, type AccountRequest, type AccountResponse } from "./public-account-request";
import { fetchSocialProviderActivity, loadSocialProviderConfig, socialAccountFromUrl, type SocialProviderConfig } from "./social-provider-activity";

/**
 * inspectPages=false (profile check not selected): only Instagram/X go to their providers; other pages are left unjudged.
 * skipUnselectedProviders (tool picker): with providers off, Instagram/X are left unjudged too, with no "disabled" source.
 */
interface Options { signal?: AbortSignal; request?: AccountRequest; now?: number; internalDomains?: string[]; includeSocialProviders?: boolean; inspectPages?: boolean; skipUnselectedProviders?: boolean; providerConfig?: SocialProviderConfig; fetchImpl?: typeof fetch }
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const github=z.object({login:z.string(),created_at:z.string().optional(),type:z.string().optional(),email:z.string().max(254).nullable().optional(),bio:z.string().max(5000).nullable().optional(),location:z.string().max(500).nullable().optional().catch(null)});
const mastodon=z.object({id:z.string().regex(/^\d{1,40}$/),acct:z.string(),created_at:z.string(),statuses_count:count,url:z.string().url(),note:z.string().max(20000).optional(),fields:z.array(z.object({name:z.string().max(500),value:z.string().max(5000)})).max(20).optional()});
export { summarizeAccountActivity, hasScorableActivity } from "./account-metrics";
import { summarizeAccountActivity } from "./account-metrics";

export function classifyAccountPage(response: AccountResponse): "available" | "empty" | "unverified" {
  if([404,410].includes(response.status)) return "empty";
  if(response.status<200 || response.status>=300) return "unverified";
  if(!response.body.trim()) return "empty";
  if(!/text\/html/i.test(response.contentType)) return "unverified";
  const title=/<title[^>]*>([\s\S]*?)<\/title>/i.exec(response.body)?.[1]?.replace(/<[^>]+>/g,"").trim()??"";
  const visible=response.body.replace(/<(head|script|style|title)\b[^>]*>[\s\S]*?<\/\1>/gi,"").replace(/<[^>]*>/g," ").replace(/&(?:nbsp|#160);/gi," ").replace(/\s+/g," ").trim();
  // Use error-page titles, not phrases in a user's bio or a post.
  if(/^(?:(?:404|410)(?:\s*[-:|]\s*|\s+))?(?:page not found|user not found|account not found|profile not found|halaman tidak ditemukan)(?:\s*[-|:].*)?$/i.test(title)) return "empty";
  const heading=/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(response.body)?.[1]?.replace(/<[^>]+>/g,"").trim()??"";
  if(/^(?:sorry[,!]?[\s]*)?(?:this (?:page|account) (?:isn't|is not) available|(?:page|account|user|profile) (?:not found|does not exist))[.!]?$/i.test(heading)) return "empty";
  if(/<input\b[^>]*type=["']password["']/i.test(response.body)) return "unverified";
  if(/(?:captcha|access denied|just a moment|security check|log in|sign in)/i.test(title) || (!visible && /<script\b/i.test(response.body))) return "unverified";
  if(!visible && !/<(?:img|video|iframe|canvas)\b/i.test(response.body)) return "empty";
  return "available";
}

async function providerActivity(node: IdentityNode, request: AccountRequest, signal: AbortSignal, now:number): Promise<{status:"available"|"empty"|"unverified";activity?:AccountActivity;contacts?:PublishedContact[];location?:NodeLocationSignal[]}|null> {
  const url=new URL(canonicalAccountUrl(node.url!));
  const get=async(raw:string)=>{
    const result=await request(raw,AbortSignal.any([signal,AbortSignal.timeout(4500)]));
    return {result,json:()=>JSON.parse(result.body) as unknown};
  };
  if(url.hostname==="github.com" && /^\/[\w-]{1,39}$/.test(url.pathname)) {
    const login=url.pathname.slice(1),sourceUrl=`https://api.github.com/users/${encodeURIComponent(login)}`;
    const {result,json}=await get(sourceUrl);
    if(result.status===404) return {status:"empty"};
    if(result.status!==200) return {status:"unverified"};
    const account=github.parse(json());
    if(account.login.toLowerCase()!==login.toLowerCase()) return {status:"unverified"};
    let timestamps:string[]=[];
    try {
      const events=await get(`${sourceUrl}/events/public?per_page=100`);
      if(events.result.status===200) {
        const parsed=z.array(z.object({id:z.string(),actor:z.object({login:z.string()}),created_at:z.string()})).max(100).parse(events.json());
        timestamps=[...new Map(parsed.filter(event=>event.actor.login.toLowerCase()===login.toLowerCase()).map(event=>[event.id,event.created_at])).values()];
      }
    } catch { /* Profile confirmation survives unavailable activity. */ }
    const place=account.location?.replace(/\s+/g," ").trim().slice(0,120);
    return {status:"available",location:place?[{kind:"profile_location",value:place,source:"GitHub (lokasi profil)"}]:undefined,contacts:extractPublishedContacts([{field:"email publik GitHub",text:account.email},{field:"bio GitHub",text:account.bio}],node.url!),activity:summarizeAccountActivity({source:"GitHub public API",sourceUrl,createdAt:account.created_at,timestamps,sampleKind:"activity_events",limitations:["GitHub menyediakan event aktivitas publik, bukan jumlah posting media sosial. Total posting tidak tersedia. Maksimal 100 event; rentang API dapat terbatas."]},now)};
  }
  if(["mastodon.social","mastodon.cloud","mastodon.xyz","mas.to","fosstodon.org"].includes(url.hostname) && /^\/@[\w.-]+$/.test(url.pathname)) {
    const handle=url.pathname.slice(2),sourceUrl=`https://${url.hostname}/api/v1/accounts/lookup?acct=${encodeURIComponent(handle)}`;
    const {result,json}=await get(sourceUrl);
    if(result.status===404) return {status:"empty"};
    if(result.status!==200) return {status:"unverified"};
    const account=mastodon.parse(json());
    if(account.acct.toLowerCase()!==handle.toLowerCase() || canonicalAccountUrl(account.url)!==canonicalAccountUrl(node.url!)) return {status:"unverified"};
    let timestamps:string[]=[];
    try {
      const statuses=await get(`https://${url.hostname}/api/v1/accounts/${account.id}/statuses?limit=40&exclude_reblogs=true`);
      if(statuses.result.status===200) {
        const parsed=z.array(z.object({id:z.string(),created_at:z.string(),account:z.object({id:z.string()}),reblog:z.unknown().nullable().optional()})).max(40).parse(statuses.json());
        timestamps=[...new Map(parsed.filter(post=>post.account.id===account.id&&!post.reblog).map(post=>[post.id,post.created_at])).values()];
      }
    } catch { /* Keep the valid account metadata. */ }
    return {status:"available",contacts:extractPublishedContacts([{field:"bio Mastodon",text:account.note},...(account.fields??[]).map(f=>({field:`kolom profil Mastodon "${f.name.slice(0,40)}"`,text:f.value}))],node.url!),activity:summarizeAccountActivity({source:"Mastodon public API",sourceUrl,createdAt:account.created_at,totalPosts:account.statuses_count,timestamps,limitations:["Sampel maksimal 40 status publik asli, tanpa boost. Jumlah status akun dapat mencakup aktivitas di luar sampel; waktu pembuatan akun dapat dibulatkan oleh server."]},now)};
  }
  return null;
}

const scannerFound=(node:IdentityNode)=>!!node.userScanner&&node.userScanner.confidence!=="conflicting"&&node.availability?.status==="available";
/** Keep contacts from earlier sources (e.g. user-scanner metadata) when a page inspection adds its own. */
function mergeContacts(existing:PublishedContact[]|undefined,added:PublishedContact[]):PublishedContact[] {
  const out=[...(existing??[])];
  for(const c of added) if(!out.some(o=>o.kind===c.kind&&o.value===c.value)) out.push(c);
  return out;
}
const withoutInternal=(contacts:PublishedContact[],internalDomains?:string[])=>contacts.filter(c=>c.kind!=="email"||!isInternalEmailDomain(c.value.split("@")[1]!,internalDomains));

function assertPublicProfileUrl(raw:string,internalDomains:string[]=[]):URL {
  const parsed=publicAccountUrl(raw);
  if(internalDomains.map(v=>v.trim().toLowerCase()).filter(Boolean).some(domain=>parsed.hostname===domain||parsed.hostname.endsWith(`.${domain}`))) throw new Error("Internal host");
  return parsed;
}

export interface ProfileInspection { status:"available"|"empty"|"unverified"; activity?:AccountActivity; contacts:PublishedContact[]; location?:NodeLocationSignal[] }

/**
 * Free inspection of one profile: GitHub/Mastodon public APIs, otherwise the profile page
 * itself (same-site redirects only). Returns contacts the page publishes. Throws on blocked URLs.
 */
export async function inspectPublicProfile(node:IdentityNode,options:{request?:AccountRequest;signal:AbortSignal;now:number;internalDomains?:string[]}):Promise<ProfileInspection> {
  const parsed=assertPublicProfileUrl(node.url!,options.internalDomains);
  const request=options.request??requestPublicAccount;
  const provider=await providerActivity(node,request,options.signal,options.now);
  if(provider) return {status:provider.status,activity:provider.activity,contacts:provider.status==="available"?withoutInternal(provider.contacts??[],options.internalDomains):[],...(provider.status==="available"&&provider.location?.length?{location:provider.location}:{})};
  let current=parsed.href;
  for(let step=0;step<3;step++) {
    const response=await request(current,AbortSignal.any([options.signal,AbortSignal.timeout(3500)]));
    if(response.status>=300 && response.status<400 && response.location) {
      const next=publicAccountUrl(new URL(response.location,current).href);
      if(next.hostname.replace(/^www\./,"")!==parsed.hostname.replace(/^www\./,"") || next.protocol!=="https:" || /\/(?:login|signin|auth)(?:\/|$)/i.test(next.pathname) || next.pathname==="/") break;
      current=next.href;continue;
    }
    const status=classifyAccountPage(response);
    return {status,contacts:status==="available"?withoutInternal(extractContactsFromHtml(response.body,current),options.internalDomains):[]};
  }
  return {status:"unverified",contacts:[]};
}

export async function enrichAccountActivity(report: IdentityReport,options:Options={}): Promise<IdentityReport> {
  if(report.kind!=="username") return report;
  const now=options.now??Date.now(),request=options.request??requestPublicAccount;
  const providerConfig=options.providerConfig??loadSocialProviderConfig();
  const paidEnabled=options.includeSocialProviders!==false;
  const signal=AbortSignal.any([AbortSignal.timeout(paidEnabled&&(providerConfig.apifyToken||providerConfig.twitterApiKey)?55000:20000),...(options.signal?[options.signal]:[])]);
  const skipSocial=!paidEnabled&&options.skipUnselectedProviders===true;
  const profiles=report.nodes.filter(n=>{
    if(n.kind!=="profile"||!n.url) return false;
    const social=!!socialAccountFromUrl(n.url);
    return social?!skipSocial:options.inspectPages!==false;
  });
  const pending:IdentityNode[]=[];
  // Resolve the input handle even when scanner WAF/Unknown results omitted Instagram/X.
  // A direct candidate enters the graph only after the provider confirms its profile.
  if(paidEnabled) for(const [platform,host] of [["instagram","instagram.com"],["x","x.com"]] as const) {
    const url=`https://${host}/${report.target}`;
    const account=socialAccountFromUrl(url);
    if(account&&!profiles.some(node=>canonicalAccountUrl(node.url!)===canonicalAccountUrl(account.profileUrl))) {
      const node:IdentityNode={id:`provider-${platform}`,kind:"profile",label:platform==="instagram"?"Instagram":"X",evidence:"candidate",source:platform==="instagram"?"Apify / Instagram":"TwitterAPI.io / X",url:account.profileUrl,detail:"Handle ditanyakan langsung ke penyedia; belum merupakan bukti kepemilikan identitas."};
      pending.push(node);profiles.push(node);
    }
  }
  const removed=new Set<string>();let checked=0;
  const queue=[...profiles].sort((a,b)=>(b.contributors?.length??1)-(a.contributors?.length??1));
  const providerCounts={instagram:0,x:0};
  async function inspect(node:IdentityNode) {
    let status:"available"|"empty"|"unverified"="unverified";
    let reason="Profil belum dapat diperiksa (batas akses, jaringan, atau waktu). Tidak dianggap sebagai halaman kosong.";
    try {
      const social=socialAccountFromUrl(node.url!);
      if(social) assertPublicProfileUrl(node.url!,options.internalDomains);
      let provider:Awaited<ReturnType<typeof providerActivity>>;
      if(social) {
        const providerName=social.platform==="instagram"?"Apify / Instagram":"TwitterAPI.io / X";
        if(!paidEnabled || providerCounts[social.platform]>=2) {
          provider={status:"unverified"};
          node.activityStatus={provider:providerName,status:!paidEnabled?"disabled":"limited",message:!paidEnabled?"Pengambilan metrik Instagram/X dinonaktifkan; API penyedia tidak dipanggil.":"Batas dua akun per penyedia dalam satu pencarian tercapai."};
        } else {
          providerCounts[social.platform]++;
          const result=await fetchSocialProviderActivity(social,{signal,now,config:providerConfig,fetchImpl:options.fetchImpl,cache:!options.fetchImpl});
          provider=result;
          node.activityStatus=result.diagnostic;
          if(result.status==="available"&&result.location?.length) node.locationSignals=result.location;
        }
        if(provider) {
          status=provider.status;
          if(provider.activity) node.activity=provider.activity;
          const contacts=provider.status==="available"?withoutInternal(provider.contacts??[],options.internalDomains):[];
          if(contacts.length) node.publishedContacts=mergeContacts(node.publishedContacts,contacts);
        }
      } else {
        const inspection=await inspectPublicProfile(node,{request,signal,now,internalDomains:options.internalDomains});
        status=inspection.status;
        if(inspection.activity) node.activity=inspection.activity;
        if(inspection.contacts.length) node.publishedContacts=mergeContacts(node.publishedContacts,inspection.contacts);
        if(inspection.location) node.locationSignals=inspection.location;
      }
      if(status==="available") reason="Halaman/profil dapat diakses pada sumber publik. Kepemilikan akun belum diverifikasi.";
    } catch { /* A timeout or block is not a nonexistent account. */ }
    // A profile user-scanner already fetched (API/page) stays: many sites block plain page fetches.
    if(scannerFound(node)&&status!=="available") { checked++; return; }
    if(status==="empty") removed.add(node.id);
    else node.availability={status,reason,checkedAt:new Date(now).toISOString()};
    checked++;
  }
  await Promise.all(Array.from({length:Math.min(20,queue.length)},async()=>{
    while(queue.length && !signal.aborted) {const node=queue.shift()!;await inspect(node);}
  }));
  for(const node of queue) if(!scannerFound(node)) node.availability={status:"unverified",reason:"Belum diperiksa karena batas waktu pencarian; bukan bukti halaman kosong.",checkedAt:new Date(now).toISOString()};
  for(const node of pending) if(node.availability?.status==="available") {
    node.detail="Profil pada handle ini dikonfirmasi penyedia. Kesamaan username bukan bukti bahwa akun lain dimiliki orang yang sama.";
    report.nodes.push(node);
    report.edges.push({from:"target",to:node.id,label:"Handle dikonfirmasi penyedia; pemilik belum diverifikasi",evidence:"candidate",sourceUrl:node.url,checkedAt:new Date(now).toISOString()});
  }
  // Also clean legacy child links defensively; new merges produce one node per account.
  for(const edge of report.edges) if(removed.has(edge.from)) removed.add(edge.to);
  report.nodes=report.nodes.filter(node=>!removed.has(node.id));
  report.edges=report.edges.filter(edge=>!removed.has(edge.from)&&!removed.has(edge.to));
  const unverified=report.nodes.filter(node=>node.kind==="profile"&&node.availability?.status==="unverified").length;
  report.filtering={checkedProfiles:checked,removedProfiles:profiles.filter(n=>removed.has(n.id)).length,unverifiedProfiles:unverified,uncheckedProfiles:queue.length};
  if(profiles.length) report.sources.push({name:"Pemeriksaan profil & aktivitas",status:unverified?"limited":"ok",message:`${checked}/${profiles.length} profil diperiksa; ${report.filtering.removedProfiles} halaman kosong/tidak ditemukan dihapus. ${unverified} profil belum dapat dikonfirmasi. Data aktivitas memakai API publik yang didukung; data platform tertutup tidak ditebak.${options.inspectPages===false?" Cek halaman profil lain tidak dipilih.":""}`});
  for(const name of ["Apify / Instagram","TwitterAPI.io / X"] as const) {
    const diagnostics=profiles.map(n=>n.activityStatus).filter(d=>d?.provider===name);
    if(!diagnostics.length)continue;
    const status=diagnostics.every(d=>d?.status==="not_found")?"empty":diagnostics.some(d=>d?.status==="ok")?(diagnostics.every(d=>d?.status==="ok")?"ok":"limited"):diagnostics.some(d=>d?.status==="missing_key"||d?.status==="disabled")?"blocked":"limited";
    report.sources.push({name,status,message:[...new Set(diagnostics.map(d=>d!.message))].join(" ")});
  }
  return report;
}
