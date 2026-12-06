import { describe, expect, it, vi } from "vitest";
import { fetchSocialProviderActivity, loadSocialProviderConfig, socialAccountFromUrl, type SocialAccount } from "@/lib/tools/social-provider-activity";
import { enrichAccountActivity } from "@/lib/tools/account-activity";
import type { IdentityReport } from "@/features/identity-osint/types";

const now=Date.parse("2026-12-02T00:00:00Z");
const x:SocialAccount={platform:"x",handle:"example",profileUrl:"https://x.com/example"};
const ig:SocialAccount={platform:"instagram",handle:"example",profileUrl:"https://www.instagram.com/example/"};
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
const config={apifyToken:"test-apify-secret",twitterApiKey:"test-twitter-secret",apifyMaxChargeUsd:0.05};
const time=(index:number)=>new Date(now-(100-index)*3600000).toISOString();
const xUser={status:"success",data:{id:"42",userName:"example",createdAt:"Tue Jan 01 00:00:00 +0000 2019",statusesCount:321,protected:false}};
const tweets=(start=0,count=20)=>Array.from({length:count},(_,i)=>({id:String(start+i),createdAt:time(start+i),isRetweet:false,retweeted_tweet:{},author:{id:"42",userName:"example"},text:"private text should not reach the AI",location:"do not retain"}));

function apifyFetch(options:{private?:boolean;date?:boolean;profileError?:boolean;running?:boolean;postFailure?:boolean}={}) {
  return vi.fn<typeof fetch>(async(raw,init)=>{
    const url=new URL(String(raw));
    if(url.pathname.endsWith("/abort"))return response({data:{id:"postRun",status:"ABORTED"}});
    if(url.pathname.includes("/actors/")) {
      const profile=url.pathname.includes("profile-scraper");
      return response({data:{id:profile?"profileRun":"postRun",status:options.running&&!profile?"RUNNING":"SUCCEEDED",defaultDatasetId:profile?"profileData":"postData"}});
    }
    if(url.pathname.includes("/actor-runs/"))return response({data:{id:"postRun",status:"RUNNING",defaultDatasetId:"postData"}});
    if(url.pathname.includes("profileData"))return response(options.profileError?[{username:"example",error:"not_found"}]:[{id:"123",username:"example",postsCount:100,private:options.private??false,about:options.date===false?null:{date_joined:"January 2019",date_joined_as_timestamp:1546300800},biography:"private-contact@example.com",latestPosts:[]}]);
    if(options.postFailure)return response({error:"quota"},429);
    expect(init?.method).toBe("GET");
    return response(Array.from({length:30},(_,i)=>({id:String(i),ownerId:"123",ownerUsername:"example",timestamp:time(i),caption:"private content",displayUrl:"https://media.example/secret.jpg",isPinned:false})));
  });
}

describe("provider configuration and account recognition",()=>{
  it("reads server-only keys, tolerates empty primary aliases and bounds the charge cap",()=>{
    expect(loadSocialProviderConfig({APIFY_API_TOKEN:"",APIFY_TOKEN:" fallback ",TWITTERAPI_IO_API_KEY:" key ",APIFY_MAX_TOTAL_CHARGE_USD:"999"})).toMatchObject({apifyToken:"fallback",twitterApiKey:"key",apifyMaxChargeUsd:0.05});
    expect(loadSocialProviderConfig({APIFY_API_TOKEN:"your-key",TWITTERAPI_IO_API_KEY:"placeholder"}).apifyToken).toBeUndefined();
  });
  it.each(["https://www.instagram.com/example/","https://instagram.com/Example?utm_source=test"])("recognizes a canonical Instagram account: %s",url=>expect(socialAccountFromUrl(url)?.platform).toBe("instagram"));
  it.each(["https://twitter.com/Example/","https://www.x.com/example"])("recognizes X aliases: %s",url=>expect(socialAccountFromUrl(url)?.platform).toBe("x"));
  it.each(["https://instagram.com/p/ABC","https://instagram.com/reel/abc","https://x.com/home","https://x.com/i","https://x.com/invalid.name","https://instagram.com/example?user=other","https://user:pass@x.com/example","https://x.com:8443/example","https://fake-x.com/example"])("rejects non-profile or unsafe URLs: %s",url=>expect(socialAccountFromUrl(url)).toBeNull());
  it("does not contact services when keys are absent",async()=>{
    const fetchImpl=vi.fn<typeof fetch>();
    for(const account of [x,ig])expect((await fetchSocialProviderActivity(account,{now,signal:AbortSignal.timeout(1000),config:{},fetchImpl})).diagnostic.status).toBe("missing_key");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("TwitterAPI.io activity adapter",()=>{
  it("pages by numeric user ID, deduplicates originals and keeps only the requested author",async()=>{
    const first=tweets();first[1]!.isRetweet=true;first[2]!.author.id="different";
    const fetchImpl=vi.fn<typeof fetch>().mockResolvedValueOnce(response(xUser)).mockResolvedValueOnce(response({status:"success",data:{tweets:first},has_next_page:true,next_cursor:"tl:next&safe=1"})).mockResolvedValueOnce(response({status:"success",data:{tweets:[...tweets(19,20)]},has_next_page:false,next_cursor:""}));
    const result=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl});
    expect(result.activity).toMatchObject({source:"TwitterAPI.io / X",sampleSize:37,totalPosts:321,createdAt:"2019-01-01T00:00:00.000Z"});
    expect(result.activity?.duplicateSampleSize).toBe(37);
    expect(result.activity?.duplicatePercent).toBeCloseTo(36*100/37);
    const last=new URL(String(fetchImpl.mock.calls[2]![0]));
    expect(last.searchParams.get("userId")).toBe("42");expect(last.searchParams.get("userName")).toBeNull();expect(last.searchParams.get("cursor")).toBe("tl:next&safe=1");
    for(const [url,init] of fetchImpl.mock.calls) {expect(new URL(String(url)).origin).toBe("https://api.twitterapi.io");expect(init?.headers).toMatchObject({"X-API-Key":config.twitterApiKey});expect(init?.redirect).toBe("error");expect(String(url)).not.toContain(config.twitterApiKey);}
    expect(JSON.stringify(result)).not.toMatch(/private text|do not retain|test-twitter-secret/);
  });
  it("bounds pagination to three calls even when more tweets exist",async()=>{
    let page=0;
    const fetchImpl=vi.fn<typeof fetch>(async url=>String(url).includes("/info?")?response(xUser):response({status:"success",data:{tweets:tweets(page++*20)},has_next_page:true,next_cursor:`cursor-${page}`}));
    const result=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl});
    expect(fetchImpl).toHaveBeenCalledTimes(4);expect(result.activity?.sampleSize).toBe(60);
  });
  it("does not page repeatedly when the cursor repeats",async()=>{
    const fetchImpl=vi.fn<typeof fetch>().mockResolvedValueOnce(response(xUser)).mockImplementation(async()=>response({status:"success",data:{tweets:tweets()},has_next_page:true,next_cursor:"same"}));
    await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl});
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
  it("distinguishes a missing account from suspension and provider errors",async()=>{
    const missing=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:vi.fn().mockResolvedValue(response({status:"error",msg:"user not found"}))});
    expect(missing.status).toBe("empty");
    const suspended=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:vi.fn().mockResolvedValue(response({status:"success",data:{unavailable:true,unavailableReason:"Suspended"}}))});
    expect(suspended.status).toBe("unverified");expect(suspended.activity).toBeUndefined();
  });
  it("keeps profile metadata on feed failures and avoids protected tweets",async()=>{
    const fetchImpl=vi.fn<typeof fetch>().mockResolvedValueOnce(response(xUser)).mockResolvedValueOnce(response({error:"rate limited"},429));
    const result=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl});
    expect(result).toMatchObject({status:"available",diagnostic:{status:"limited"},activity:{sampleSize:0,totalPosts:321}});
    const privateFetch=vi.fn<typeof fetch>().mockResolvedValue(response({...xUser,data:{...xUser.data,protected:true}}));
    const privateResult=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:privateFetch});
    expect(privateFetch).toHaveBeenCalledOnce();expect(privateResult.activity?.sampleSize).toBe(0);
  });
  it.each([401,403,402,429,500])("does not report HTTP %d service failures as nonexistent accounts",async status=>{
    const result=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:vi.fn().mockResolvedValue(response({message:"secret raw provider body"},status))});
    expect(result.status).toBe("unverified");expect(JSON.stringify(result)).not.toMatch(/secret raw|test-twitter-secret/);
  });
  it("rejects another user's returned profile",async()=>{
    const fetchImpl=vi.fn<typeof fetch>().mockResolvedValue(response({...xUser,data:{...xUser.data,userName:"someone_else"}}));
    const result=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl});
    expect(result.activity).toBeUndefined();expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

describe("Apify Instagram activity adapter",()=>{
  it("runs official Actors with bounded costs and forwards only sanitized metrics",async()=>{
    const fetchImpl=apifyFetch();
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(1000),config,fetchImpl});
    expect(result.activity).toMatchObject({source:"Apify / Instagram",sampleSize:30,totalPosts:100,createdAt:"2019-01-01T00:00:00.000Z",createdAtPrecision:"month"});
    expect(result.diagnostic.status).toBe("ok");
    const starts=fetchImpl.mock.calls.filter(([url])=>String(url).includes("/actors/"));
    expect(starts).toHaveLength(2);
    for(const [raw,init] of fetchImpl.mock.calls) {const url=new URL(String(raw));expect(url.origin).toBe("https://api.apify.com");expect(url.searchParams.has("token")).toBe(false);expect(init?.headers).toMatchObject({Authorization:`Bearer ${config.apifyToken}`});expect(init?.redirect).toBe("error");}
    for(const [raw] of starts){const url=new URL(String(raw));expect(url.searchParams.get("maxTotalChargeUsd")).toBe("0.05");expect(url.searchParams.get("timeout")).toBe("45");}
    const inputs=starts.map(([,init])=>JSON.parse(init!.body as string));
    expect(inputs).toContainEqual({usernames:["example"],includeAboutSection:true});
    expect(inputs).toContainEqual({username:["example"],resultsLimit:50,skipPinnedPosts:true,dataDetailLevel:"basicData"});
    // A self-published bio email is extracted for the contact pivot; the raw bio, captions and media are not forwarded.
    expect(result.contacts).toEqual([{kind:"email",value:"private-contact@example.com",field:"bio Instagram",sourceUrl:"https://www.instagram.com/example/"}]);
    expect(JSON.stringify({...result,contacts:undefined})).not.toMatch(/private-contact|private content|secret.jpg|test-apify-secret/);
  });
  it("does not invent an account creation date from its earliest post",async()=>{
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:apifyFetch({date:false})});
    expect(result.activity).toMatchObject({createdAt:null,sampleSize:30,totalPosts:100});expect(result.diagnostic.status).toBe("limited");
  });
  it("excludes pinned posts, other owners and duplicate IDs",async()=>{
    const base=apifyFetch();
    const fetchImpl=vi.fn<typeof fetch>(async(url,init)=>String(url).includes("postData")?response([
      {id:"1",ownerId:"123",timestamp:time(1)},{id:"1",ownerId:"123",timestamp:time(1)},
      {id:"2",ownerId:"other",timestamp:time(2)},{id:"3",ownerId:"123",timestamp:time(3),isPinned:true},
    ]):base(url,init));
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(1000),config,fetchImpl});
    expect(result.activity?.sampleSize).toBe(1);
  });
  it("ignores posts of private accounts even if the upstream returns them",async()=>{
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:apifyFetch({private:true})});
    expect(result.activity?.sampleSize).toBe(0);expect(result.diagnostic.status).toBe("limited");
  });
  it("keeps account data when a post Actor fails and aborts unfinished runs",async()=>{
    const fetchImpl=apifyFetch({running:true});
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(1000),config,fetchImpl});
    expect(result).toMatchObject({status:"available",diagnostic:{status:"limited"},activity:{sampleSize:0}});
    expect(fetchImpl.mock.calls.some(([url,init])=>String(url).endsWith("/postRun/abort")&&init?.method==="POST")).toBe(true);
  });
  it("only removes an explicitly missing matching account",async()=>{
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:apifyFetch({profileError:true})});
    expect(result.status).toBe("empty");
  });
  it("bounds payload size and never returns raw malformed data",async()=>{
    const result=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:vi.fn().mockResolvedValue(new Response("x".repeat(2_000_001)))});
    expect(result).toMatchObject({status:"unverified",diagnostic:{status:"unavailable"}});
  });
});

describe("social providers in the authenticated enrichment flow",()=>{
  const report=():IdentityReport=>({kind:"username",target:"example",checkedAt:new Date(now).toISOString(),nodes:[{id:"target",kind:"target",label:"example",source:"Input",detail:"Target",evidence:"input"},{id:"ig",kind:"profile",label:"Instagram",source:"Maigret",url:ig.profileUrl,detail:"Candidate",evidence:"candidate"}],edges:[{from:"target",to:"ig",label:"Candidate",evidence:"candidate"}],sources:[],notices:[],searches:[]});
  it("surfaces missing keys without deleting candidate accounts or sending requests",async()=>{
    const fetchImpl=vi.fn<typeof fetch>(),request=vi.fn();
    const result=await enrichAccountActivity(report(),{now,providerConfig:{},fetchImpl,request});
    expect(result.nodes[1]?.activityStatus?.status).toBe("missing_key");expect(result.sources.find(s=>s.name==="Apify / Instagram")?.status).toBe("blocked");
    expect(result.nodes).toHaveLength(2);expect(fetchImpl).not.toHaveBeenCalled();expect(request).not.toHaveBeenCalled();
  });
  it("does not consume provider credits when AI is disabled",async()=>{
    const fetchImpl=vi.fn<typeof fetch>();
    const result=await enrichAccountActivity(report(),{now,providerConfig:config,includeSocialProviders:false,fetchImpl});
    expect(result.nodes[1]?.activityStatus?.status).toBe("disabled");expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("attaches sanitized provider metrics to the existing unified account node",async()=>{
    const result=await enrichAccountActivity(report(),{now,providerConfig:config,fetchImpl:apifyFetch()});
    expect(result.nodes).toHaveLength(2);expect(result.nodes[1]?.activity?.source).toBe("Apify / Instagram");
    expect(result.sources.find(s=>s.name==="Apify / Instagram")?.status).toBe("ok");
  });
  it("resolves Instagram directly when scanners have no positive matches, without adding duplicate nodes",async()=>{
    const input=report();input.nodes=input.nodes.filter(n=>n.kind==="target");input.edges=[];
    const result=await enrichAccountActivity(input,{now,providerConfig:{apifyToken:config.apifyToken},fetchImpl:apifyFetch()});
    expect(result.nodes.filter(n=>n.kind==="profile")).toHaveLength(1);
    expect(result.nodes[1]).toMatchObject({id:"provider-instagram",activity:{source:"Apify / Instagram"}});
    expect(result.edges).toHaveLength(1);
  });
  it("does not add unconfirmed direct-provider candidates to the graph",async()=>{
    const input=report();input.nodes=input.nodes.filter(n=>n.kind==="target");input.edges=[];
    const result=await enrichAccountActivity(input,{now,providerConfig:{twitterApiKey:config.twitterApiKey},fetchImpl:vi.fn().mockResolvedValue(response({message:"outage"},503))});
    expect(result.nodes).toHaveLength(1);expect(result.edges).toHaveLength(0);
    expect(result.sources.find(s=>s.name==="TwitterAPI.io / X")?.status).toBe("limited");
  });
  it("reports missing provider configuration even when scanners find no Instagram or X profiles",async()=>{
    const input=report();input.nodes=input.nodes.filter(n=>n.kind==="target");input.edges=[];
    const fetchImpl=vi.fn<typeof fetch>();
    const result=await enrichAccountActivity(input,{now,providerConfig:{},fetchImpl});
    expect(result.nodes).toHaveLength(1);expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.sources.filter(source=>source.name.includes("Instagram")||source.name.includes("TwitterAPI.io")).map(source=>source.status)).toEqual(["blocked","blocked"]);
  });
});

describe("location published by Instagram and X accounts",()=>{
  /** Real-shaped rows: the profile Actor's About + businessAddress, the post Actor's locationName per post. */
  function locatedFetch(options:{private?:boolean}={}) {
    const base=apifyFetch();
    return vi.fn<typeof fetch>(async(url,init)=>{
      const u=String(url);
      if(u.includes("profileData"))return response([{id:"123",username:"example",postsCount:100,private:options.private??false,
        about:{country:"Indonesia",date_joined:"January 2019",date_joined_as_timestamp:1546300800},
        businessAddress:{street_address:"Jl. Rumah Pribadi 7",city_name:"Bandung",zip_code:"40111",latitude:-6.9,longitude:107.6},
        latestPosts:[{id:"9",ownerId:"123",timestamp:time(9),locationName:"Bandung, Indonesia"}]}]);
      if(u.includes("postData"))return response([
        {id:"1",ownerId:"123",timestamp:time(1),locationName:"Bandung, Indonesia"},
        {id:"2",ownerId:"123",timestamp:time(2),locationName:"Bandung, Indonesia"},
        {id:"9",ownerId:"123",timestamp:time(9),locationName:"Bandung, Indonesia"},
        {id:"3",ownerId:"123",timestamp:time(3),locationName:"Pantai Kuta, Bali"},
        {id:"4",ownerId:"other",timestamp:time(4),locationName:"Paris, France"},
        {id:"5",ownerId:"123",timestamp:time(5),locationName:"Tokyo, Japan",isPinned:true},
      ]);
      return base(url,init);
    });
  }
  it("reports the About country, the business city and the owner's geotags, never the street or another owner's tags",async()=>{
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:locatedFetch()});
    expect(result.location).toHaveLength(4);
    expect(result.location).toEqual(expect.arrayContaining([
      {kind:"platform_country",value:"Indonesia",source:"Instagram (About)"},
      {kind:"business_address",value:"Bandung",city:"Bandung",source:"Instagram (alamat bisnis)"},
      {kind:"geotag",value:"Bandung, Indonesia",count:3,source:"Instagram (geotag posting)"},
      {kind:"geotag",value:"Pantai Kuta, Bali",count:1,source:"Instagram (geotag posting)"},
    ]));
    expect(JSON.stringify(result)).not.toMatch(/Rumah Pribadi|40111|107\.6|-6\.9|Paris|Tokyo/);
  });
  it("keeps only the About country for a private account",async()=>{
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:locatedFetch({private:true})});
    expect(result.location?.filter(s=>s.kind==="geotag")).toEqual([]);
    expect(result.location).toContainEqual({kind:"platform_country",value:"Indonesia",source:"Instagram (About)"});
  });
  it("reports the X profile location but never tweet locations",async()=>{
    const fetchImpl=vi.fn<typeof fetch>().mockResolvedValueOnce(response({...xUser,data:{...xUser.data,location:"  Bandung, Jawa Barat "}})).mockResolvedValueOnce(response({status:"success",data:{tweets:tweets()},has_next_page:false,next_cursor:""}));
    const result=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl});
    expect(result.location).toEqual([{kind:"profile_location",value:"Bandung, Jawa Barat",source:"X (lokasi profil)"}]);
    expect(JSON.stringify(result)).not.toContain("do not retain");
    const blank=await fetchSocialProviderActivity(x,{now,signal:AbortSignal.timeout(1000),config,fetchImpl:vi.fn<typeof fetch>().mockResolvedValueOnce(response({...xUser,data:{...xUser.data,location:" "}})).mockResolvedValueOnce(response({status:"success",data:{tweets:[]},has_next_page:false,next_cursor:""}))});
    expect(blank.location??[]).toEqual([]);
  });
  it("attaches the provider's location signals to the account node during enrichment",async()=>{
    const input:IdentityReport={kind:"username",target:"example",checkedAt:new Date(now).toISOString(),nodes:[{id:"target",kind:"target",label:"example",source:"Input",detail:"Target",evidence:"input"},{id:"ig",kind:"profile",label:"Instagram",source:"Maigret",url:ig.profileUrl,detail:"Candidate",evidence:"candidate"}],edges:[],sources:[],notices:[],searches:[]};
    const result=await enrichAccountActivity(input,{now,providerConfig:{apifyToken:config.apifyToken},fetchImpl:locatedFetch()});
    expect(result.nodes.find(n=>n.id==="ig")?.locationSignals).toContainEqual({kind:"platform_country",value:"Indonesia",source:"Instagram (About)"});
  });
});

describe("Instagram runner on an unreliable network",()=>{
  const reset=()=>Object.assign(new TypeError("fetch failed"),{cause:Object.assign(new Error("read ECONNRESET"),{code:"ECONNRESET"})});
  it("retries reads that fail with a connection reset instead of losing the account data",async()=>{
    const base=apifyFetch();let failures=2;
    const fetchImpl=vi.fn<typeof fetch>(async(url,init)=>{
      if(String(url).includes("profileData")&&failures-->0)throw reset();
      return base(url,init);
    });
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(5000),config,fetchImpl});
    expect(result.status).toBe("available");
    expect(result.activity?.totalPosts).toBe(100);
  });
  it("keeps the partial posts of a run that timed out (Apify status TIMED-OUT)",async()=>{
    const base=apifyFetch();
    const fetchImpl=vi.fn<typeof fetch>(async(url,init)=>{
      const u=new URL(String(url));
      if(u.pathname.includes("/actors/")&&u.pathname.includes("post-scraper"))return response({data:{id:"postRun",status:"TIMED-OUT",defaultDatasetId:"postData"}});
      return base(url,init);
    });
    const result=await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(5000),config,fetchImpl});
    expect(result.activity?.sampleSize).toBe(30);
    expect(result.diagnostic.status).toBe("limited");
  });
  it("polls a running Actor with short waits",async()=>{
    const fetchImpl=apifyFetch({running:true});
    await fetchSocialProviderActivity(ig,{now,signal:AbortSignal.timeout(5000),config,fetchImpl});
    const polls=fetchImpl.mock.calls.map(([url])=>new URL(String(url))).filter(u=>u.pathname.startsWith("/v2/actor-runs/")&&!u.pathname.endsWith("/abort"));
    expect(polls.length).toBeGreaterThan(0);
    for(const poll of polls)expect(Number(poll.searchParams.get("waitForFinish"))).toBeLessThanOrEqual(15);
  });
});
