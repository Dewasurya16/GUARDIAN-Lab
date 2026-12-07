import { describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";
import { enrichAccountActivity, hasScorableActivity, summarizeAccountActivity } from "@/lib/tools/account-activity";
import { isPublicAccountAddress, publicAccountUrl, requestPublicAccount, type AccountRequest } from "@/lib/tools/public-account-request";

const now=Date.parse("2026-12-02T00:00:00Z");
const stamps=Array.from({length:30},(_,i)=>new Date(now-(30-i)*3600000).toISOString());
const html=(body:string,status=200)=>({status,body,contentType:"text/html"});
const json=(body:unknown,status=200)=>({status,body:JSON.stringify(body),contentType:"application/json"});
function report(urls=["https://example.com/person"]):IdentityReport {
  return {kind:"username",target:"person",checkedAt:new Date(now).toISOString(),nodes:[{id:"target",label:"person",kind:"target",evidence:"input",source:"Input",detail:"Target"},...urls.map((url,i)=>({id:`n${i}`,label:`Profile ${i}`,kind:"profile" as const,evidence:"candidate" as const,source:"Maigret",detail:"Candidate",url}))],edges:urls.map((_,i)=>({from:"target",to:`n${i}`,label:"Candidate",evidence:"candidate"})),sources:[],notices:[],searches:[]};
}

describe("public account page filtering",()=>{
  it.each([404,410])("removes confirmed absent HTTP %d profiles from cards and graph",async status=>{
    const input=report();
    await enrichAccountActivity(input,{now,request:async()=>html("Not found",status)});
    expect(input.nodes).toHaveLength(1);expect(input.edges).toHaveLength(0);
    expect(input.filtering?.removedProfiles).toBe(1);
  });
  it.each(["", "   ", "<html><body></body></html>","<html><head><title>Person</title></head><body></body></html>","<title>Page not found | Example</title><h1>Not found</h1>","<title>Example</title><h1>Sorry, this page isn't available.</h1>"])("removes demonstrably empty or soft-404 pages: %s",async body=>{
    const input=await enrichAccountActivity(report(),{now,request:async()=>html(body)});
    expect(input.filtering?.removedProfiles).toBe(1);
  });
  it.each([403,429,500])("retains inaccessible HTTP %d accounts as unverified",async status=>{
    const input=await enrichAccountActivity(report(),{now,request:async()=>html("Blocked",status)});
    expect(input.nodes).toHaveLength(2);expect(input.nodes[1]?.availability?.status).toBe("unverified");
  });
  it("retains JavaScript shells, challenge pages and error phrases inside real biographies",async()=>{
    for(const body of ["<html><script>loadProfile()</script><body></body></html>","<title>Just a moment</title>Loading", "<title>Person</title><p>I wrote a book called Page not found.</p>"]) {
      const input=await enrichAccountActivity(report(),{now,request:async()=>html(body)});
      expect(input.nodes).toHaveLength(2);
    }
  });
  it("retains profiles when transport fails and does not expose raw errors",async()=>{
    const input=await enrichAccountActivity(report(),{now,request:async()=>{throw new Error("secret upstream headers");}});
    expect(input.nodes[1]?.availability?.status).toBe("unverified");
    expect(JSON.stringify(input)).not.toContain("secret upstream headers");
  });
  it("follows only same-site safe redirects and rechecks each response",async()=>{
    const request=vi.fn<AccountRequest>().mockResolvedValueOnce({...html("",301),location:"https://www.example.com/person/"}).mockResolvedValueOnce(html("<title>Person</title>Profile"));
    const input=await enrichAccountActivity(report(),{request,now});
    expect(request).toHaveBeenCalledTimes(2);expect(input.nodes[1]?.availability?.status).toBe("available");
    const blocked=vi.fn<AccountRequest>().mockResolvedValue({...html("",302),location:"http://127.0.0.1/private"});
    const other=await enrichAccountActivity(report(),{request:blocked,now});
    expect(blocked).toHaveBeenCalledOnce();expect(other.nodes[1]?.availability?.status).toBe("unverified");
  });
  it("does not follow login, homepage, or cross-site redirects as a profile",async()=>{
    for(const location of ["/login","/","https://other.com/person"]) {
      const request=vi.fn<AccountRequest>().mockResolvedValue({...html("",302),location});
      const input=await enrichAccountActivity(report(),{request,now});
      expect(request).toHaveBeenCalledOnce();expect(input.nodes[1]?.availability?.status).toBe("unverified");
    }
  });
  it("does not send unsupported identifiers or configured internal hosts",async()=>{
    const request=vi.fn<AccountRequest>();
    await enrichAccountActivity({...report(),kind:"email"},{request,now});
    await enrichAccountActivity(report(["https://app.company.net/person"]),{request,now,internalDomains:["company.net"]});
    expect(request).not.toHaveBeenCalled();
  });
});

describe("account activity evidence",()=>{
  it("computes creation age, sample frequency and cadence from actual timestamps",()=>{
    const activity=summarizeAccountActivity({source:"test",sourceUrl:"https://example.com/person",createdAt:"2026-01-01T00:00:00Z",totalPosts:100,timestamps:[...stamps,"invalid",new Date(now+1000).toISOString()]},now);
    expect(activity).toMatchObject({totalPosts:100,sampleSize:30,windowHours:29,medianIntervalMinutes:60,intervalVariation:0,postsPerDay:24});
    expect(hasScorableActivity(activity)).toBe(true);
    expect(hasScorableActivity({...activity,createdAt:null})).toBe(false);
    expect(hasScorableActivity({...activity,sampleSize:3})).toBe(false);
  });
  it("does not turn invalid/future creation dates, zero gaps or empty samples into scores",()=>{
    const activity=summarizeAccountActivity({source:"test",sourceUrl:"https://example.com/person",createdAt:"2099-01-01",timestamps:[stamps[0]!,stamps[0]!]},now);
    expect(activity.createdAt).toBeNull();expect(activity.intervalVariation).toBeNull();expect(activity.postsPerDay).toBeNull();
    expect(hasScorableActivity(activity)).toBe(false);
  });
  it("gets Mastodon counts and account creation, excluding boosts, other authors and duplicate posts",async()=>{
    const request=vi.fn<AccountRequest>(async url=>url.includes("/lookup")?json({id:"123",acct:"person",created_at:"2025-01-01T00:00:00Z",statuses_count:200,url:"https://mastodon.social/@person"}):json([
      ...stamps.map((created_at,i)=>({id:String(i),created_at,account:{id:"123"},reblog:null})),
      {id:"0",created_at:stamps[0],account:{id:"123"},reblog:null},
      {id:"b",created_at:stamps[0],account:{id:"123"},reblog:{id:"boost"}},
      {id:"x",created_at:stamps[0],account:{id:"other"},reblog:null},
    ]));
    const input=await enrichAccountActivity(report(["https://mastodon.social/@person"]),{request,now});
    expect(input.nodes[1]?.activity).toMatchObject({totalPosts:200,sampleSize:30,sampleKind:"posts",medianIntervalMinutes:60});
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("confirms GitHub profile but labels events separately and never substitutes repository count for posts",async()=>{
    const request=vi.fn<AccountRequest>(async url=>url.includes("events/public")?json(stamps.map((created_at,i)=>({id:String(i),created_at,actor:{login:"person"}}))):json({login:"person",created_at:"2020-01-01T00:00:00Z",public_repos:999}));
    const input=await enrichAccountActivity(report(["https://github.com/person"]),{request,now});
    expect(input.nodes[1]?.activity).toMatchObject({sampleKind:"activity_events",totalPosts:null,sampleSize:30});
    expect(JSON.stringify(input.nodes[1]?.activity)).not.toContain("999");
  });
  it("keeps the location a GitHub profile publishes",async()=>{
    const request=vi.fn<AccountRequest>(async url=>url.includes("events/public")?json([]):json({login:"person",created_at:"2020-01-01T00:00:00Z",location:" Medan, Sumatera Utara "}));
    const input=await enrichAccountActivity(report(["https://github.com/person"]),{request,now});
    expect(input.nodes[1]?.locationSignals).toEqual([{kind:"profile_location",value:"Medan, Sumatera Utara",source:"GitHub (lokasi profil)"}]);
    const none=await enrichAccountActivity(report(["https://github.com/person"]),{now,request:async url=>url.includes("events/public")?json([]):json({login:"person",location:null})});
    expect(none.nodes[1]?.locationSignals).toBeUndefined();
  });
  it("keeps confirmed account metadata when feed is unavailable",async()=>{
    const request=vi.fn<AccountRequest>().mockResolvedValueOnce(json({login:"person",created_at:"2020-01-01"})).mockRejectedValueOnce(new Error("timeout"));
    const input=await enrichAccountActivity(report(["https://github.com/person"]),{request,now});
    expect(input.nodes[1]?.availability?.status).toBe("available");expect(input.nodes[1]?.activity?.sampleSize).toBe(0);
  });
  it("requires API actor identity to match the found account",async()=>{
    const input=await enrichAccountActivity(report(["https://github.com/person"]),{now,request:async()=>json({login:"different"})});
    expect(input.nodes[1]?.availability?.status).toBe("unverified");expect(input.nodes[1]?.activity).toBeUndefined();
  });
});

describe("profile request SSRF boundary",()=>{
  it.each(["127.0.0.1","10.0.0.1","169.254.169.254","192.168.1.1","100.64.0.1","224.0.0.1","::1","::ffff:127.0.0.1","fd00::1","fe80::1","2001:db8::1","2001:0db8:0:0::1"])("blocks %s",address=>expect(isPublicAccountAddress(address)).toBe(false));
  it.each(["8.8.8.8","1.1.1.1","2606:4700:4700::1111"])("allows public address %s",address=>expect(isPublicAccountAddress(address)).toBe(true));
  it.each(["https://localhost/x","https://127.0.0.1/x","https://[::1]/x","https://user:pass@example.com/x","https://example.com:8443/x","file:///secret","https://app.internal/x"])("rejects unsafe URL %s",url=>expect(()=>publicAccountUrl(url)).toThrow());
  it("rejects DNS resolutions to private addresses before opening a socket",async()=>{
    const lookup=vi.fn().mockResolvedValue([{address:"127.0.0.1",family:4}]);
    await expect(requestPublicAccount("https://example.com/person",AbortSignal.timeout(1000),lookup)).rejects.toThrow("Non-public DNS");
  });
});

it.runIf(process.env.RUN_ACCOUNT_SMOKE==="1")("checks public profile metadata and AI scoring against real services",async()=>{
  process.loadEnvFile(".env.local");
  const input=await enrichAccountActivity(report(["https://mastodon.social/@Gargron","https://github.com/torvalds"]));
  const activities=input.nodes.filter(n=>n.activity);
  expect(activities.length).toBeGreaterThan(0);
  expect(activities.some(n=>n.activity!.sampleSize>=20)).toBe(true);
  const {profileIdentityWithAi}=await import("@/lib/ai/identity-profiler");
  const ai=await profileIdentityWithAi(input);
  expect(ai.status).toBe("completed");
  expect(ai.profile?.accountAnalyses?.some(a=>a.botScore!==null)).toBe(true);
  console.log(JSON.stringify({sources:input.sources.map(s=>({name:s.name,status:s.status})),samples:activities.map(n=>({source:n.activity!.source,sampleSize:n.activity!.sampleSize,windowHours:n.activity!.windowHours})),provider:ai.provider,analyses:ai.profile?.accountAnalyses?.map(a=>({nodeId:a.nodeId,verdict:a.verdict,botScore:a.botScore}))}));
},60000);

describe("profile page check left out by the analyst",()=>{
  it("does not fetch or judge non-social pages when only the paid Instagram/X check runs",async()=>{
    const request=vi.fn<AccountRequest>(async()=>html("<title>Jane</title><h1>Jane</h1>"));
    const input=report(["https://github.com/person","https://www.instagram.com/person"]);
    await enrichAccountActivity(input,{now,request,inspectPages:false,includeSocialProviders:false});
    expect(request).not.toHaveBeenCalled();
    expect(input.nodes.find(n=>n.url==="https://github.com/person")?.availability).toBeUndefined();
  });
});

describe("Instagram/X left out by the analyst (tool picker)",()=>{
  it("leaves Instagram/X unjudged and reports no blocked provider",async()=>{
    const request=vi.fn<AccountRequest>(async()=>html("<title>Jane</title><h1>Jane</h1><p>Bio</p>"));
    const input=report(["https://example.com/person","https://www.instagram.com/person"]);
    await enrichAccountActivity(input,{now,request,includeSocialProviders:false,skipUnselectedProviders:true});
    const ig=input.nodes.find(n=>n.url==="https://www.instagram.com/person")!;
    expect(ig.availability).toBeUndefined();
    expect(ig.activityStatus).toBeUndefined();
    expect(input.sources.map(s=>s.name)).not.toContain("Apify / Instagram");
    expect(input.sources.find(s=>s.name==="Pemeriksaan profil & aktivitas")?.message).toContain("1/1 profil diperiksa");
  });
  it("keeps the legacy behaviour (blocked provider row) without the flag",async()=>{
    const input=report(["https://www.instagram.com/person"]);
    await enrichAccountActivity(input,{now,request:async()=>html("x"),includeSocialProviders:false});
    expect(input.sources.find(s=>s.name==="Apify / Instagram")?.status).toBe("blocked");
  });
  it("says other pages were not checked when only the paid provider ran",async()=>{
    const input=report(["https://example.com/person","https://www.instagram.com/person"]);
    await enrichAccountActivity(input,{now,request:async()=>html("x"),inspectPages:false,includeSocialProviders:false});
    expect(input.sources.find(s=>s.name==="Pemeriksaan profil & aktivitas")?.message).toContain("Cek halaman profil lain tidak dipilih");
  });
});
