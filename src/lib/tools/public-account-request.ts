import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { isPrivateOrReservedIpv4 } from "@/lib/ai/hybrid-router";

export interface AccountResponse { status: number; body: string; contentType: string; location?: string }
export type AccountRequest = (url: string, signal: AbortSignal) => Promise<AccountResponse>;

export function isPublicAccountAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a,b,c]=address.split(".").map(Number);
    return !isPrivateOrReservedIpv4(address) && a! < 224 &&
      !(a===192 && b===0 && (c===0 || c===2)) && !(a===198 && (b===18 || b===19 || (b===51 && c===100))) && !(a===203 && b===0 && c===113);
  }
  // Only global IPv6 unicast; reject mapped IPv4, 6to4, documentation and Teredo.
  if(isIP(address)!==6) return false;
  const normalized=new URL(`http://[${address}]/`).hostname.slice(1,-1);
  return /^[23][0-9a-f]{3}:/i.test(normalized) && !/^2001:(?:db8:|0*:)/i.test(normalized) && !/^2002:/i.test(normalized);
}

export function publicAccountUrl(raw: string): URL {
  const url=new URL(raw);
  const host=url.hostname.toLowerCase();
  if(!["http:","https:"].includes(url.protocol) || url.username || url.password || url.port || isIP(host.replace(/^\[|\]$/g,"")) ||
    !host.includes(".") || /(?:^|\.)(?:localhost|local|internal|corp|lan|onion|i2p|intranet|home\.arpa)$/.test(host)) throw new Error("Non-public profile URL");
  return url;
}

/** Pin the validated DNS result to the actual socket; never follow redirects implicitly. */
export async function requestPublicAccount(raw: string, signal: AbortSignal, lookup: typeof dns.lookup = dns.lookup): Promise<AccountResponse> {
  signal.throwIfAborted();
  const url=publicAccountUrl(raw);
  const records=await new Promise<Awaited<ReturnType<typeof dns.lookup>> | {address:string;family:number}[]>((resolve,reject)=>{
    const abort=()=>reject(new Error("Account request cancelled"));
    signal.addEventListener("abort",abort,{once:true});
    lookup(url.hostname,{all:true}).then(resolve,reject).finally(()=>signal.removeEventListener("abort",abort));
  });
  const addresses=Array.isArray(records)?records:[records];
  if(!addresses.length || addresses.some(record=>!isPublicAccountAddress(record.address))) throw new Error("Non-public DNS result");
  signal.throwIfAborted();
  const address=addresses[0]!;
  return new Promise((resolve,reject)=>{
    const request=(url.protocol==="https:"?https:http).request(url,{
      signal,method:"GET",family:address.family,
      lookup:(_hostname,_options,callback)=>callback(null,address.address,address.family),
      headers:{Accept:"text/html,application/json","Accept-Encoding":"identity","User-Agent":"GUARDIAN-Lab public-account-review"},
    },response=>{
      const chunks:Buffer[]=[];let length=0;
      response.on("data",(chunk:Buffer)=>{length+=chunk.length;if(length>1_000_000){request.destroy(new Error("Profile response too large"));return;}chunks.push(chunk);});
      response.on("error",reject);
      response.on("end",()=>resolve({status:response.statusCode??0,body:Buffer.concat(chunks).toString("utf8"),contentType:String(response.headers["content-type"]??""),location:response.headers.location}));
    });
    request.on("error",reject);
    request.end();
  });
}
