import type { AccountActivity } from "@/features/identity-osint/types";

const factorLimit="Sampel publik terbatas; interval teratur dapat berasal dari penjadwalan manusia. Skor bukan probabilitas terkalibrasi atau verifikasi identitas.";

export function summarizeAccountActivity(input: {source:string;sourceUrl:string;createdAt?:string|null;createdAtPrecision?:AccountActivity["createdAtPrecision"];totalPosts?:number|null;sampleKind?:AccountActivity["sampleKind"];timestamps:string[];posts?:{timestamp:string;text?:string}[];limitations?:string[]},now:number): AccountActivity {
  const parsedCreated=Date.parse(input.createdAt??"");
  const createdAt=Number.isFinite(parsedCreated) && parsedCreated<=now && parsedCreated>=0 ? new Date(parsedCreated).toISOString():null;
  const timestamps=input.timestamps.map(Date.parse).filter(time=>Number.isFinite(time)&&time<=now&&time>=(createdAt?parsedCreated:0)).sort((a,b)=>a-b);
  // Equal timestamps from distinct posts remain: simultaneous posts are relevant to cadence.
  const gaps=timestamps.slice(1).map((time,i)=>(time-timestamps[i]!)/60000);
  const mean=gaps.length?gaps.reduce((sum,n)=>sum+n,0)/gaps.length:0;
  const sorted=[...gaps].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
  const median=sorted.length?(sorted.length%2?sorted[middle]!:(sorted[middle-1]!+sorted[middle]!)/2):null;
  const windowHours=timestamps.length>1?(timestamps.at(-1)!-timestamps[0]!)/3600000:0;
  // Text is used transiently for exact normalized duplicates, never retained in the report.
  const posts=(input.posts??[]).filter(post=>{const time=Date.parse(post.timestamp);return Number.isFinite(time)&&time<=now&&time>=(createdAt?parsedCreated:0);});
  const texts=posts.map(post=>post.text?.normalize("NFKC").toLocaleLowerCase("id-ID").replace(/\s+/g," ").trim());
  const sameSample=posts.length===timestamps.length && [...posts].map(p=>Date.parse(p.timestamp)).sort((a,b)=>a-b).every((time,i)=>time===timestamps[i]);
  const duplicateComplete=sameSample&&texts.length>0&&texts.every(Boolean);
  const duplicatePercent=duplicateComplete?(texts.length-new Set(texts).size)*100/texts.length:null;
  return {source:input.source,sourceUrl:input.sourceUrl,checkedAt:new Date(now).toISOString(),createdAt,createdAtPrecision:input.createdAtPrecision??"instant",
    accountAgeDays:createdAt?Math.floor((now-parsedCreated)/86400000):null,totalPosts:input.totalPosts??null,sampleKind:input.sampleKind??"posts",sampleSize:timestamps.length,
    windowHours,postsPerDay:windowHours>0?(timestamps.length-1)*24/windowHours:null,medianIntervalMinutes:median,
    duplicatePercent,duplicateSampleSize:duplicateComplete?texts.length:0,
    intervalVariation:mean>0?Math.sqrt(gaps.reduce((sum,n)=>sum+(n-mean)**2,0)/gaps.length)/mean:null,
    sampledTimestamps:timestamps.map(time=>new Date(time).toISOString()),limitations:[...(input.limitations??[]),factorLimit]};
}

export function hasScorableActivity(activity: AccountActivity): boolean {
  return activity.createdAt!==null && activity.sampleSize>=20 && activity.windowHours>=24 && activity.intervalVariation!==null;
}
