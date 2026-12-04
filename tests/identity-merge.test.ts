import { describe, expect, it, vi } from "vitest";
import { canonicalAccountUrl } from "@/lib/tools/identity-merge";
import { lookupIdentity } from "@/lib/tools/identity-osint";

const result=(findings:object[])=>({version:"test",checked:findings.length,findings});
const hit=(site:string,url:string,status="Claimed")=>({site,url,status});

describe("dual-engine identity consolidation",()=>{
  it("substitutes duplicate accounts with one node and preserves both provenances",async()=>{
    const report=await lookupIdentity({target:"example"},{run:async()=>result([hit("GitHub","https://github.com/Example/")]),runSherlock:async()=>result([hit("Github","https://www.github.com/example?utm_source=sherlock")])});
    expect(report.aggregation).toEqual({inputProfiles:2,uniqueProfiles:1,duplicatesRemoved:1});
    const profile=report.nodes.find(n=>n.kind==="profile")!;
    expect(profile.source).toBe("Maigret + Sherlock");
    expect(profile.contributors?.map(c=>c.engine)).toEqual(["Maigret","Sherlock"]);
    expect(report.nodes.filter(n=>n.kind==="social")).toHaveLength(0);
    expect(report.edges).toHaveLength(1);
    expect(report.edges[0]).toMatchObject({sourceUrl:profile.url,checkedAt:report.checkedAt,evidence:"candidate"});
    expect(report.checks).toHaveLength(2);
    expect(new Set(report.nodes.map(n=>n.id)).size).toBe(report.nodes.length);
    expect(report.edges.every(e=>report.nodes.some(n=>n.id===e.from)&&report.nodes.some(n=>n.id===e.to))).toBe(true);
  });
  it("does not merge different accounts just because platform or username is shared",async()=>{
    const report=await lookupIdentity({target:"example"},{run:async()=>result([hit("Forum","https://forum.example/user/Example")]),runSherlock:async()=>result([hit("Forum","https://forum.example/user/example"),hit("Other","https://other.example/example")])});
    expect(report.aggregation?.uniqueProfiles).toBe(3);
    expect(report.aggregation?.duplicatesRemoved).toBe(0);
  });
  it("preserves query IDs and meaningful fragments while normalizing safe aliases",()=>{
    expect(canonicalAccountUrl("https://example.com/?id=1")).not.toBe(canonicalAccountUrl("https://example.com/?id=2"));
    expect(canonicalAccountUrl("https://example.com/#!/one")).not.toBe(canonicalAccountUrl("https://example.com/#!/two"));
    expect(canonicalAccountUrl("http://twitter.com/Example/")).toBe(canonicalAccountUrl("https://x.com/example"));
  });
  it.each(["Maigret","Sherlock"])("keeps the other engine's results when %s fails",async engine=>{
    const fail=async()=>{throw new Error("private traceback");};
    const pass=async()=>result([hit("GitHub","https://github.com/example")]);
    const report=await lookupIdentity({target:"example"},{run:engine==="Maigret"?fail:pass,runSherlock:engine==="Sherlock"?fail:pass});
    expect(report.aggregation?.uniqueProfiles).toBe(1);
    expect(report.sources.find(s=>s.name===engine)?.status).toBe("unavailable");
    expect(JSON.stringify(report)).not.toContain("private traceback");
  });
  it("runs both engines and preserves conflicting detections as separate evidence",async()=>{
    const run=vi.fn(async()=>result([hit("GitHub","https://github.com/example")]));
    const runSherlock=vi.fn(async()=>result([hit("GitHub","https://github.com/example","Available")]));
    const report=await lookupIdentity({target:"example"},{run,runSherlock});
    expect(run).toHaveBeenCalledOnce();expect(runSherlock).toHaveBeenCalledOnce();
    expect(report.nodes.find(n=>n.kind==="profile")?.source).toBe("Maigret");
    expect(report.checks?.map(c=>c.status)).toEqual(["Claimed","Available"]);
  });
});
