import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";

/** Conservative account identity: preserve significant queries and unknown-site case. */
export function canonicalAccountUrl(raw: string): string {
  const url=new URL(raw);
  const aliases:Record<string,string>={"www.github.com":"github.com","www.instagram.com":"instagram.com","www.twitter.com":"x.com","twitter.com":"x.com","www.x.com":"x.com"};
  url.hostname=aliases[url.hostname]??url.hostname;
  if(["github.com","instagram.com","x.com"].includes(url.hostname)) {url.protocol="https:";url.pathname=url.pathname.toLowerCase();}
  url.pathname=url.pathname.replace(/\/+$/,"")||"/";
  for(const key of [...url.searchParams.keys()]) if(/^utm_/i.test(key)||["fbclid","gclid"].includes(key))url.searchParams.delete(key);
  url.searchParams.sort();
  return url.href;
}

export function mergeIdentityReports(base: IdentityReport, reports: IdentityReport[]): IdentityReport {
  const output:IdentityReport={...base,nodes:[...base.nodes],edges:[],sources:reports.flatMap(r=>r.sources),checks:reports.flatMap(r=>r.checks??[])};
  const groups=new Map<string,IdentityNode>();
  let inputProfiles=0;
  for(const report of reports) for(const node of report.nodes) {
    if(node.kind!=="profile"||!node.url)continue;
    inputProfiles++;
    const key=canonicalAccountUrl(node.url);
    const existing=groups.get(key);
    const contributors=node.contributors??[{engine:node.source as "Maigret"|"Sherlock",site:node.label,url:node.url,originalNodeId:node.id}];
    if(existing) existing.contributors!.push(...contributors);
    else groups.set(key,{...node,contributors:[...contributors]});
  }
  for(const node of groups.values()) {
    const engines=[...new Set(node.contributors!.map(c=>c.engine))];
    node.source=engines.join(" + ");
    node.detail=`${node.source} mendeteksi kandidat akun pada URL profil yang sama. ${node.contributors!.length>1?"Temuan duplikat disubstitusi menjadi satu node; sumber asli tetap tercatat. ":""}Ini belum membuktikan identitas pemilik.`;
    output.nodes.push(node);
    output.edges.push({from:"target",to:node.id,label:engines.length>1?"ditemukan kedua mesin":"kandidat username sama",evidence:"candidate",sourceUrl:node.url,checkedAt:base.checkedAt});
  }
  output.aggregation={inputProfiles,uniqueProfiles:groups.size,duplicatesRemoved:inputProfiles-groups.size};
  return output;
}
