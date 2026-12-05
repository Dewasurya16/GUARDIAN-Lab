import { randomBytes, createHash } from "node:crypto";
import { mkdir,readFile,writeFile,rename,unlink,rmdir } from "node:fs/promises";
import path from "node:path";

interface Link { userId:string; expires:number }
interface Pending {feature:string; expires:number }
interface Pairing {telegramId:string; telegramName:string; expires:number}
interface Counter {count:number; until:number}
interface State {codes:Record<string,Link>;links:Record<string,Link>;pending:Record<string,Pending>;updates:Record<string,number>;limits:Record<string,Counter>;
  pairings:Record<string,Pairing>;pairFailures:Record<string,Counter>;strikes:Record<string,Counter>}
const empty=():State=>({codes:{},links:{},pending:{},updates:{},limits:{},pairings:{},pairFailures:{},strikes:{}});
/** No 0/O/1/I/L: the code is read on a phone and typed on a computer. 31 symbols × 8 ≈ 39.6 bits, plus a 5-attempt limit. */
const PAIR_ALPHABET="ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const PAIR_CODE_TTL_MS=300000,PAIR_MAX_FAILURES=5,STRIKE_WINDOW_MS=900000;
export function normalizePairCode(raw:string):string|null {
  const code=raw.toUpperCase().replace(/[\s-]/g,"");
  return code.length===8&&[...code].every(c=>PAIR_ALPHABET.includes(c))?code:null;
}
function pairCode():string {
  let code="";
  while(code.length<8){for(const byte of randomBytes(16)){if(byte<PAIR_ALPHABET.length*Math.floor(256/PAIR_ALPHABET.length)&&code.length<8)code+=PAIR_ALPHABET[byte%PAIR_ALPHABET.length];}}
  return code;
}
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");

/** Shared persistent volume required. Atomic directory lock serializes all app workers.
 * Fail closed on missing/corrupt storage or contention. No passwords/tokens stored.
 */
export function createTelegramStore(directory=path.join(process.cwd(),".data","telegram"),now=()=>Date.now()) {
  async function transaction<T>(operation:(s:State)=>T):Promise<T> {
    await mkdir(directory,{recursive:true,mode:0o700});
    const lock=path.join(directory,"lock");
    let acquired=false;
    for(let attempt=0;attempt<40;attempt++){
      try{await mkdir(lock);acquired=true;break;}catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;await new Promise(r=>setTimeout(r,50));}
    }
    if(!acquired)throw new Error("Telegram store busy");
    const file=path.join(directory,"state.json"),temporary=path.join(directory,`${randomBytes(16).toString("hex")}.tmp`);
    try{
      let state:State;
      try{state=JSON.parse(await readFile(file,"utf8"));}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;state=empty();}      if(!state.pending)state.pending={};state.pairings??={};state.pairFailures??={};state.strikes??={};      const time=now();
      for(const key of Object.keys(state.codes))if(state.codes[key]!.expires<=time)delete state.codes[key];
      for(const key of Object.keys(state.links))if(state.links[key]!.expires<=time)delete state.links[key];
      for(const key of Object.keys(state.pending))if(state.pending[key]!.expires<=time)delete state.pending[key];
      for(const key of Object.keys(state.updates))if(state.updates[key]!<=time)delete state.updates[key];
      for(const key of Object.keys(state.limits))if(state.limits[key]!.until<=time)delete state.limits[key];
      for(const map of [state.pairings,state.pairFailures,state.strikes] as Record<string,{expires?:number;until?:number}>[])
        for(const key of Object.keys(map))if((map[key]!.expires??map[key]!.until!)<=time)delete map[key];
      const result=operation(state);
      await writeFile(temporary,JSON.stringify(state),{mode:0o600});await rename(temporary,file);
      return result;
    }finally{await unlink(temporary).catch(()=>{});await rmdir(lock);}
  }
  return {
    issue:(userId:string)=>transaction(s=>{
      for(const key of Object.keys(s.codes))if(s.codes[key]!.userId===userId)delete s.codes[key];
      if(Object.keys(s.codes).length>=1000)throw new Error("Capacity reached");
      const code=randomBytes(24).toString("base64url");s.codes[hash(code)]={userId,expires:now()+600000};return code;
    }),
    redeem:(code:string,telegramId:string)=>transaction(s=>{
      if(!/^[A-Za-z0-9_-]{32}$/.test(code))return false;
      const key=hash(code),entry=s.codes[key];if(!entry)return false;
      delete s.codes[key];
      for(const id of Object.keys(s.links))if(s.links[id]!.userId===entry.userId)delete s.links[id];
      if(Object.keys(s.links).length>=10000)throw new Error("Capacity reached");
      s.links[telegramId]={userId:entry.userId,expires:now()+86400000};return true;
    }),
    get:(telegramId:string)=>transaction(s=>s.links[telegramId]??null),
    /** Bot-issued code for the local-website login: the bot shows it, the signed-in web user confirms it. */
    issuePairing:(telegramId:string,telegramName:string)=>transaction(s=>{
      for(const key of Object.keys(s.pairings))if(s.pairings[key]!.telegramId===telegramId)delete s.pairings[key];
      if(Object.keys(s.pairings).length>=1000)throw new Error("Capacity reached");
      const code=pairCode();s.pairings[hash(code)]={telegramId,telegramName:telegramName.slice(0,80),expires:now()+PAIR_CODE_TTL_MS};return code;
    }),
    /** Returns the requesting Telegram identity so the web user can check it before confirming. */
    previewPairing:(raw:string,userId:string)=>transaction(s=>{
      const failures=s.pairFailures[userId];
      if(failures&&failures.count>=PAIR_MAX_FAILURES)return {status:"locked" as const};
      const code=normalizePairCode(raw),entry=code?s.pairings[hash(code)]:undefined;
      if(!entry){s.pairFailures[userId]={count:(failures?.count??0)+1,until:failures?.until??now()+600000};return {status:"invalid" as const};}
      return {status:"ok" as const,telegramName:entry.telegramName,expiresAt:entry.expires};
    }),
    claimPairing:(raw:string,userId:string)=>transaction(s=>{
      const failures=s.pairFailures[userId];
      if(failures&&failures.count>=PAIR_MAX_FAILURES)return {status:"locked" as const};
      const code=normalizePairCode(raw),key=code?hash(code):"",entry=key?s.pairings[key]:undefined;
      if(!entry){s.pairFailures[userId]={count:(failures?.count??0)+1,until:failures?.until??now()+600000};return {status:"invalid" as const};}
      delete s.pairings[key];delete s.pairFailures[userId];
      for(const id of Object.keys(s.links))if(s.links[id]!.userId===userId)delete s.links[id];
      if(Object.keys(s.links).length>=10000)throw new Error("Capacity reached");
      s.links[entry.telegramId]={userId,expires:now()+86400000};
      return {status:"linked" as const,telegramId:entry.telegramId,telegramName:entry.telegramName};
    }),
    /** Count a blocked prompt-injection attempt; returns the count within the window. */
    strike:(telegramId:string)=>transaction(s=>{
      const entry=s.strikes[telegramId]??{count:0,until:now()+STRIKE_WINDOW_MS};
      entry.count++;s.strikes[telegramId]=entry;return entry.count;
    }),
    strikes:(telegramId:string)=>transaction(s=>s.strikes[telegramId]?.count??0),
    setPending:(telegramId:string,feature:string)=>transaction(s=>{s.pending[telegramId]={feature,expires:now()+600000};}),
    getPending:(telegramId:string)=>transaction(s=>s.pending[telegramId]?.feature??null),
    clearPending:(telegramId:string)=>transaction(s=>{delete s.pending[telegramId];}),
    /** The Telegram chat linked to an app account, so the web app can push a message to the analyst's own chat. */
    telegramIdFor:(userId:string)=>transaction(s=>Object.keys(s.links).find(key=>s.links[key]!.userId===userId)??null),
    revoke:(telegramId:string)=>transaction(s=>{delete s.links[telegramId];delete s.pending[telegramId];}),
    revokeUser:(userId:string)=>transaction(s=>{
      for(const key of Object.keys(s.links))if(s.links[key]!.userId===userId)delete s.links[key];
      for(const key of Object.keys(s.codes))if(s.codes[key]!.userId===userId)delete s.codes[key];
      for(const key of Object.keys(s.pending))delete s.pending[key];
    }),
    accept:(updateId:number,telegramId:string)=>transaction(s=>{
      if(s.updates[String(updateId)])return false;
      if(Object.keys(s.updates).length>=50000||Object.keys(s.limits).length>=10000)return false;
      s.updates[String(updateId)]=now()+86400000;
      const limit=s.limits[telegramId]??{count:0,until:now()+60000};
      s.limits[telegramId]=limit;return ++limit.count<=10;
    }),
  };
}
export const telegramStore=createTelegramStore();
