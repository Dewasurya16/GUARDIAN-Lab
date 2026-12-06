import crypto from "node:crypto";
import { z } from "zod";
import type { HuntEvidence, HuntSourceConfig, HuntSourceId, HuntSourceStatus } from "@/features/apt-hunting/types";
import type { OsintExternalIntel } from "./threat-intel-enrichment";
import { isReservedHost, normalizeIndicator, type NormalizedIndicator } from "./apt-indicator";
import { detectSensitiveIndicators } from "@/lib/ai/hybrid-router";
import { fetchWithRetry } from "@/lib/http/network-retry";

export interface HuntSourceDeps {
  fetchImpl?: typeof fetch; env?: Record<string, string | undefined>;
  timeoutMs?: number; cache?: boolean; now?: () => number;
  resolvedIps?: string[];
}
export interface SourceResult {
  status: HuntSourceStatus; evidence: HuntEvidence[];
  malicious: boolean; concerning: boolean;
  vtStats?: { malicious: number; suspicious: number; harmless: number };
}
const metadata: Record<HuntSourceId, { name: string; key: string; note: string }> = {
  threatfox: { name: "ThreatFox", key: "ABUSECH_AUTH_KEY", note: "Community API · Auth-Key · fair use; tag malware bukan atribusi APT." },
  urlhaus: { name: "URLhaus", key: "ABUSECH_AUTH_KEY", note: "Community API · Auth-Key · fair use; pencarian laporan, tanpa mengunduh payload." },
  urlscan: { name: "urlscan.io", key: "URLSCAN_API_KEY", note: "Pencarian arsip saja; kuota sesuai akun. Tidak mengirim pemindaian baru." },
  virustotal: { name: "VirusTotal", key: "VIRUSTOTAL_API_KEY", note: "Opsional; aktifkan di server setelah memastikan lisensi penggunaan institusi." },
  abuseipdb: { name: "AbuseIPDB", key: "ABUSEIPDB_API_KEY", note: "Reputasi IP · laporan 90 hari. Domain/URL: satu IP hasil DNS; skor penyedia bukan atribusi APT." },
};
export function huntSourceConfigs(env: Record<string, string | undefined> = process.env): HuntSourceConfig[] {
  return (Object.keys(metadata) as HuntSourceId[]).map(id => ({ id, name: metadata[id].name,
    ready: (id === "urlscan" || !!env[metadata[id].key]?.trim()) && (id !== "virustotal" || env.OSINT_VIRUSTOTAL_ENABLED === "true"),
    note: id === "urlscan" && !env.URLSCAN_API_KEY?.trim()
      ? "Pencarian arsip tanpa API key · kuota anonim terbatas. Isi URLSCAN_API_KEY untuk kuota akun. Tidak mengirim pemindaian baru."
      : metadata[id].note }));
}
export function clearHuntSourceCache() { cache.clear(); lastRequest.clear(); inFlight.clear(); }
const cache = new Map<string, { expires: number; result: SourceResult }>();
const inFlight = new Map<string, Promise<SourceResult>>();
const lastRequest = new Map<string, number>();
const text = z.string().max(4096);
const date = (value: unknown): string | null => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const normalized = typeof value === "number" ? value * 1000 : /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?: UTC)?$/.test(value)
    ? value.replace(/ UTC$/, "").replace(" ", "T") + "Z" : value;
  const stamp = new Date(normalized);
  return Number.isNaN(stamp.getTime()) ? null : stamp.toISOString();
};
function fixedReference(value: unknown, host: string): string | undefined {
  try { const u = new URL(String(value)); return u.protocol === "https:" && u.hostname === host && !u.username && !u.password && !u.search ? u.href : undefined; }
  catch { return undefined; }
}
async function boundedJson(response: Response) {
  if (!response.body) throw new Error("invalid_response");
  const reader = response.body.getReader(); let bytes = 0; const chunks: Uint8Array[] = [];
  try {
    for (;;) { const part = await reader.read(); if (part.done) break;
      bytes += part.value.byteLength; if (bytes > 1_000_000) throw new Error("response_too_large"); chunks.push(part.value); }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } finally { await reader.cancel().catch(() => {}); }
}
function sameIndicator(expected: NormalizedIndicator, raw: string, allowPort = false) {
  const value = allowPort && expected.kind === "ip" ? raw.replace(/:\d+$/, "").replace(/^\[|\]$/g, "") : raw;
  const actual = normalizeIndicator(value);
  return actual?.kind === expected.kind && actual.value === expected.value;
}

export async function queryHuntSource(id: HuntSourceId, target: NormalizedIndicator,
  selected: boolean, allowed: boolean, deps: HuntSourceDeps = {}): Promise<SourceResult> {
  const env = deps.env ?? process.env; const now = deps.now ?? Date.now;
  const checkedAt = new Date(now()).toISOString(); const config = huntSourceConfigs(env).find(c => c.id === id)!;
  const result = (state: HuntSourceStatus["state"], message: string): SourceResult => ({ status: {
    id, name: config.name, state, message, checkedAt }, evidence: [], malicious: false, concerning: false });
  if (!selected) return result("skipped", "Tidak dipilih oleh analis.");
  if (!allowed || isReservedHost(target.host) || detectSensitiveIndicators(target.value,
    (env.INTERNAL_DOMAINS ?? "").split(",")).hasSensitiveData || target.sensitiveUrl) {
    return result("skipped", "Kueri keluar diblokir oleh klasifikasi atau kebijakan data sensitif.");
  }
  if (!config.ready) return result("unconfigured", id === "virustotal" ? "Key atau izin lisensi di server belum diaktifkan." : "API key belum dikonfigurasi di server.");
  if (target.kind === "hash" || (target.kind === "url" && !target.schemeKnown)) return result("skipped", "Kueri eksternal memerlukan IP/domain atau URL dengan skema eksplisit.");
  if (id === "abuseipdb" && target.kind !== "ip") return result("skipped", "AbuseIPDB memerlukan IP publik. Aktifkan DNS untuk memeriksa IP hasil resolusi domain/URL.");
  const key = env[metadata[id].key]?.trim() ?? "";
  const credential = crypto.createHash("sha256").update(key).digest("hex");
  const cacheKey = crypto.createHash("sha256").update(`${id}:${credential}:${target.kind}:${target.value}`).digest("hex");
  const enabledCache = deps.cache !== false;
  const cached = enabledCache ? cache.get(cacheKey) : undefined;
  if (cached && cached.expires > now()) return { ...cached.result, status: { ...cached.result.status, checkedAt, cached: true } };
  if (enabledCache && inFlight.has(cacheKey)) return inFlight.get(cacheKey)!;
  const gate = `${id}:${credential}`;
  if (enabledCache && now() - (lastRequest.get(gate) ?? -Infinity) < (id === "virustotal" ? 15_000 : 1_000)) return result("limited", "Jeda kuota lokal sumber; coba kembali beberapa saat.");
  if (enabledCache) { if (lastRequest.size > 256) lastRequest.clear(); lastRequest.set(gate, now()); }

  const run = async (): Promise<SourceResult> => {
    const outcome = result("ok", "Pencarian selesai; tinjau bukti dan cakupannya.");
    try {
      let endpoint: string; let init: RequestInit;
      const common: RequestInit = { signal: AbortSignal.timeout(deps.timeoutMs ?? 10_000), redirect: "error", cache: "no-store" };
      if (id === "threatfox") {
        endpoint = "https://threatfox-api.abuse.ch/api/v1/";
        init = { ...common, method: "POST", headers: { "Auth-Key": key, "Content-Type": "application/json" },
          body: JSON.stringify({ query: "search_ioc", search_term: target.value, exact_match: true }) };
      } else if (id === "urlhaus") {
        endpoint = `https://urlhaus-api.abuse.ch/v1/${target.kind === "url" ? "url" : "host"}/`;
        init = { ...common, method: "POST", headers: { "Auth-Key": key, "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams(target.kind === "url" ? { url: target.value } : { host: target.host }).toString() };
      } else if (id === "urlscan") {
        const escaped = target.value.replace(/[\\"]/g, "\\$&");
        const query = target.kind === "url" ? `page.url.keyword:"${escaped}"` : target.kind === "ip" ? `page.ip:"${escaped}"` : `page.domain:"${escaped}"`;
        endpoint = `https://urlscan.io/api/v1/search/?${new URLSearchParams({ q: query, size: "10" })}`;
        init = { ...common, headers: { ...(key ? { "API-Key": key } : {}), Accept: "application/json" } };
      } else if (id === "abuseipdb") {
        endpoint = `https://api.abuseipdb.com/api/v2/check?${new URLSearchParams({ ipAddress: target.host, maxAgeInDays: "90" })}`;
        init = { ...common, headers: { Key: key, Accept: "application/json" } };
      } else {
        const path = target.kind === "url" ? `urls/${Buffer.from(target.value).toString("base64url")}`
          : `${target.kind === "ip" ? "ip_addresses" : "domains"}/${encodeURIComponent(target.value)}`;
        endpoint = `https://www.virustotal.com/api/v3/${path}`;
        init = { ...common, headers: { "x-apikey": key, Accept: "application/json" } };
      }
      // Lookups only read: a reset connection is tried again; an HTTP answer (quota, error) never is.
      const response = await fetchWithRetry(deps.fetchImpl ?? fetch, endpoint, init, { attempts: 3, baseDelayMs: 200 });
      if (!response.ok) {
        if (id === "virustotal" && response.status === 404) return result("empty", "Tidak ditemukan dalam cakupan sumber.");
        return result(response.status === 429 ? "limited" : "error", `Sumber mengembalikan HTTP ${response.status}; bukan hasil bersih.`);
      }
      const body = await boundedJson(response);
      const evidence = (suffix: string, indicator: string, relation: string, summary: string, observedAt: string | null, referenceUrl?: string, payloadHashes?: string[]) => {
        outcome.evidence.push({ id: `${id}:${suffix}`, sourceId: id, indicator, relation, summary,
          observedAt, fetchedAt: checkedAt, referenceUrl, payloadHashes });
      };
      if (id === "threatfox") {
        const status = z.object({ query_status: z.string() }).parse(body).query_status;
        // ThreatFox returns a prose `data` field when a search has no results.
        if (status === "no_result" || status === "no_results") return result("empty", "Tidak ditemukan pada cakupan ThreatFox saat ini.");
        if (status !== "ok") throw new Error("invalid_response");
        const data = z.object({ query_status: z.string(), data: z.array(z.object({ id: z.union([text, z.number()]), ioc: text,
          ioc_type: text.optional(), malware_printable: text.nullable().optional(), first_seen: text.optional(), last_seen: text.nullable().optional() })).optional() }).parse(body);
        if (data.query_status !== "ok" || !data.data) throw new Error("invalid_response");
        for (const row of data.data.slice(0, 30)) {
          if (!sameIndicator(target, row.ioc, row.ioc_type === "ip:port")) continue;
          const ref = /^\d+$/.test(String(row.id)) ? `https://threatfox.abuse.ch/ioc/${row.id}/` : undefined;
          evidence(String(row.id), row.ioc, row.ioc_type === "ip:port" ? "service_report" : "exact_report",
            `Indikator dilaporkan ThreatFox${row.malware_printable ? `; malware: ${row.malware_printable.slice(0, 120)}` : ""}. Label malware bukan identitas APT.`, date(row.last_seen ?? row.first_seen), ref);
          if (row.malware_printable && !/^unknown/i.test(row.malware_printable)) outcome.evidence.at(-1)!.malwareFamily = row.malware_printable.slice(0, 120);
        }
        outcome.malicious = outcome.evidence.length > 0;
      } else if (id === "urlhaus") {
        const payload = z.object({ response_sha256: text.nullable().optional() });
        const data = z.object({ query_status: z.string(), url: text.optional(), host: text.optional(), urlhaus_reference: text.optional(),
          date_added: text.optional(), url_status: text.optional(), payloads: z.array(payload).nullable().optional(),
          urls: z.array(z.object({ id: z.union([text,z.number()]).optional(), url: text, date_added: text.optional(),
            urlhaus_reference: text.optional() })).nullable().optional() }).parse(body);
        if (data.query_status === "no_results") return result("empty", "Tidak ditemukan pada cakupan URLhaus.");
        if (data.query_status !== "ok") throw new Error("invalid_response");
        if (target.kind === "url" && data.url && sameIndicator(target, data.url)) {
          const hashes = (data.payloads ?? []).map(p => p.response_sha256).filter((h): h is string => !!h && /^[a-f\d]{64}$/i.test(h));
          evidence("url", target.value, "exact_report", `URL tercatat sebagai distribusi malware; status sumber: ${data.url_status ?? "tidak diketahui"}.`,
            date(data.date_added), fixedReference(data.urlhaus_reference, "urlhaus.abuse.ch"), hashes);
          outcome.malicious = true;
        } else if (target.kind !== "url" && data.host && data.host.toLowerCase().replace(/\.$/, "") === target.host) {
          for (const row of (data.urls ?? []).slice(0, 10)) {
            const parsed = normalizeIndicator(row.url); if (parsed?.host !== target.host) continue;
            // Host reports do not publish full payload URLs or query strings into the result.
            evidence(String(row.id ?? outcome.evidence.length), target.host, "host_report", "Host memiliki laporan URL distribusi malware; tidak semua konten pada host terbukti berbahaya.", date(row.date_added), fixedReference(row.urlhaus_reference, "urlhaus.abuse.ch"));
          }
          outcome.concerning = outcome.evidence.length > 0;
        }
      } else if (id === "urlscan") {
        const data = z.object({ results: z.array(z.object({ _id: text, task: z.object({ time: text.optional() }).optional(),
          page: z.object({ url: text.optional(), domain: text.optional(), ip: text.optional() }) })) }).parse(body);
        for (const row of data.results.slice(0, 10)) {
          const exact = target.kind === "url" ? row.page.url && sameIndicator(target, row.page.url)
            : target.kind === "ip" ? row.page.ip === target.host : row.page.domain?.toLowerCase() === target.host;
          if (!exact) continue;
          evidence(row._id, target.value, "archived_observation", "Arsip pengamatan halaman ditemukan. Keberadaan arsip bukan verdict berbahaya atau atribusi APT.", date(row.task?.time),
            /^[a-f\d-]{36}$/i.test(row._id) ? `https://urlscan.io/result/${row._id}/` : undefined);
        }
      } else if (id === "abuseipdb") {
        const data = z.object({ data: z.object({ ipAddress: text, isPublic: z.boolean().optional(),
          abuseConfidenceScore: z.number().int().min(0).max(100), totalReports: z.number().int().nonnegative(),
          numDistinctUsers: z.number().int().nonnegative().optional(), lastReportedAt: text.nullable().optional() }) }).parse(body).data;
        if (!sameIndicator(target, data.ipAddress) || data.isPublic === false) throw new Error("invalid_response");
        outcome.concerning = data.totalReports > 0;
        evidence("ip-check", target.value, "ip_abuse_report",
          `${data.totalReports} laporan penyalahgunaan dalam 90 hari; skor AbuseIPDB ${data.abuseConfidenceScore}/100${data.numDistinctUsers !== undefined ? `; ${data.numDistinctUsers} pelapor berbeda` : ""}. Skor reputasi penyedia, bukan probabilitas atau identitas APT.`,
          date(data.lastReportedAt), `https://www.abuseipdb.com/check/${encodeURIComponent(target.host)}`);
      } else {
        const data = z.object({ data: z.object({ attributes: z.object({ last_analysis_date: z.number().optional(),
          last_analysis_stats: z.object({ malicious: z.number().nonnegative(), suspicious: z.number().nonnegative(), harmless: z.number().nonnegative() }) }) }) }).parse(body);
        const stats = data.data.attributes.last_analysis_stats;
        outcome.vtStats = stats; outcome.malicious = stats.malicious > 0; outcome.concerning = stats.suspicious > 0;
        evidence("reputation", target.value, "reputation_report", `${stats.malicious} deteksi berbahaya; ${stats.suspicious} mencurigakan. Ini reputasi, bukan atribusi kelompok.`, date(data.data.attributes.last_analysis_date));
      }
      if (!outcome.evidence.length) return result("empty", "Tidak ada indikator yang cocok tepat dalam hasil sumber.");
      outcome.status.fetchedAt = checkedAt;
      return outcome;
    } catch { return result("error", "Sumber tidak dapat diperiksa: jaringan, timeout atau format respons tidak valid. Bukan hasil bersih."); }
  };
  const promise = run().then(value => {
    if (enabledCache && (value.status.state === "ok" || value.status.state === "empty")) {
      if (cache.size >= 256) cache.delete(cache.keys().next().value!);
      cache.set(cacheKey, { expires: now() + 300_000, result: value });
    }
    return value;
  }).finally(() => inFlight.delete(cacheKey));
  if (enabledCache) inFlight.set(cacheKey, promise);
  return promise;
}

export async function queryHuntSources(target: NormalizedIndicator, selected: HuntSourceId[], allowed: boolean, deps: HuntSourceDeps = {}) {
  return Promise.all((Object.keys(metadata) as HuntSourceId[]).map(async id => {
    if (id === "abuseipdb" && target.kind !== "ip" && allowed && !target.sensitiveUrl
      && !isReservedHost(target.host) && !detectSensitiveIndicators(target.value, ((deps.env ?? process.env).INTERNAL_DOMAINS ?? "").split(",")).hasSensitiveData) {
      const ips = [...new Set((deps.resolvedIps ?? []).map(normalizeIndicator).filter((v): v is NormalizedIndicator => !!v && v.kind === "ip" && !isReservedHost(v.host)).map(v => v.value))];
      const ip = ips[0] ? normalizeIndicator(ips[0]) : null;
      if (ip) {
        const result = await queryHuntSource(id, ip, selected.includes(id), allowed, deps);
        if (selected.includes(id)) {
          result.status = { ...result.status, message: `${result.status.message} Cakupan: satu dari ${ips.length} IP publik hasil DNS; tidak mewakili seluruh domain/URL.` };
          result.evidence = result.evidence.map(e => ({ ...e, relation: "resolved_ip_abuse_report" }));
        }
        return result;
      }
    }
    return queryHuntSource(id, target, selected.includes(id), allowed, deps);
  }));
}

/** Compatibility for existing API consumers; statuses in the hunt report remain authoritative. */
export function legacyIntel(results: SourceResult[]): OsintExternalIntel {
  const vt = results.find(r => r.status.id === "virustotal"); const uh = results.find(r => r.status.id === "urlhaus");
  const queried = (r?: SourceResult) => !!r && ["ok", "empty", "error", "limited"].includes(r.status.state);
  return {
    virusTotal: { queried: queried(vt), found: !!vt?.vtStats, malicious: vt?.vtStats?.malicious ?? 0,
      suspicious: vt?.vtStats?.suspicious ?? 0, harmless: vt?.vtStats?.harmless ?? 0, error: vt?.status.state === "error" ? vt.status.message : undefined },
    urlhaus: { queried: queried(uh), found: !!uh?.evidence.length, threat: uh?.malicious ? "malware_download" : null, urlStatus: null, tags: [], error: uh?.status.state === "error" ? uh.status.message : undefined },
    sourcesUsed: results.filter(r => ["ok", "empty"].includes(r.status.state)).map(r => r.status.id),
    sourcesSkipped: results.filter(r => !["ok", "empty"].includes(r.status.state)).map(r => `${r.status.id}: ${r.status.message}`),
  };
}
