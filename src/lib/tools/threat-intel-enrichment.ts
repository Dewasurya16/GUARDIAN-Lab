export interface OsintExternalIntel {
  virusTotal: {
    queried: boolean;
    found: boolean;
    malicious: number;
    suspicious: number;
    harmless: number;
    error?: string;
  };
  urlhaus: {
    queried: boolean;
    found: boolean;
    threat: string | null;
    urlStatus: string | null;
    tags: string[];
    error?: string;
  };
  sourcesUsed: string[];
  sourcesSkipped: string[];
}

export interface ExternalIntelDeps {
  fetchImpl?: typeof fetch;
  virusTotalApiKey?: string;
  abuseChAuthKey?: string;
  timeoutMs?: number;
}

export async function enrichOsintWithThreatApis(
  target: string,
  isIp: boolean,
  deps: ExternalIntelDeps = {},
): Promise<OsintExternalIntel> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 10_000;
  const vtKey = deps.virusTotalApiKey ?? process.env.VIRUSTOTAL_API_KEY?.trim();
  const abuseKey = deps.abuseChAuthKey ?? process.env.ABUSECH_AUTH_KEY?.trim();

  const sourcesUsed: string[] = [];
  const sourcesSkipped: string[] = [];

  const virusTotal: OsintExternalIntel["virusTotal"] = {
    queried: false,
    found: false,
    malicious: 0,
    suspicious: 0,
    harmless: 0,
  };

  if (vtKey) {
    virusTotal.queried = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const endpoint = isIp
        ? `https://www.virustotal.com/api/v3/ip_addresses/${encodeURIComponent(target)}`
        : `https://www.virustotal.com/api/v3/domains/${encodeURIComponent(target)}`;

      const res = await fetchImpl(endpoint, {
        headers: { "x-apikey": vtKey, Accept: "application/json" },
        signal: controller.signal,
      });

      if (res.ok) {
        const payload = (await res.json()) as {
          data?: {
            attributes?: {
              last_analysis_stats?: {
                malicious?: number;
                suspicious?: number;
                harmless?: number;
              };
            };
          };
        };
        const stats = payload.data?.attributes?.last_analysis_stats;
        virusTotal.found = true;
        virusTotal.malicious = stats?.malicious ?? 0;
        virusTotal.suspicious = stats?.suspicious ?? 0;
        virusTotal.harmless = stats?.harmless ?? 0;
        sourcesUsed.push("virustotal_v3");
      } else if (res.status === 404) {
        sourcesUsed.push("virustotal_v3");
      } else {
        virusTotal.error = `HTTP ${res.status}`;
        sourcesSkipped.push(`virustotal_v3 (HTTP ${res.status})`);
      }
    } catch (err) {
      virusTotal.error = err instanceof Error ? err.message : String(err);
      sourcesSkipped.push(`virustotal_v3 (${virusTotal.error})`);
    } finally {
      clearTimeout(timer);
    }
  } else {
    sourcesSkipped.push("virustotal_v3 (VIRUSTOTAL_API_KEY belum diisi)");
  }

  const urlhaus: OsintExternalIntel["urlhaus"] = {
    queried: true,
    found: false,
    threat: null,
    urlStatus: null,
    tags: [],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    };
    if (abuseKey) {
      headers["Auth-Key"] = abuseKey;
    }

    const res = await fetchImpl("https://urlhaus-api.abuse.ch/v1/host/", {
      method: "POST",
      headers,
      body: new URLSearchParams({ host: target }).toString(),
      signal: controller.signal,
    });

    if (res.ok) {
      const data = (await res.json()) as {
        query_status?: string;
        urls?: Array<{
          threat?: string | null;
          url_status?: string | null;
          tags?: string[] | null;
        }>;
      };
      if (data.query_status === "ok" && Array.isArray(data.urls) && data.urls[0]) {
        urlhaus.found = true;
        urlhaus.threat = data.urls[0].threat ?? null;
        urlhaus.urlStatus = data.urls[0].url_status ?? null;
        urlhaus.tags = Array.isArray(data.urls[0].tags) ? data.urls[0].tags : [];
      }
      sourcesUsed.push("urlhaus_abuse_ch");
    } else {
      urlhaus.error =
        res.status === 401 || res.status === 403
          ? "URLhaus memerlukan ABUSECH_AUTH_KEY (gratis di auth.abuse.ch)."
          : `HTTP ${res.status}`;
      sourcesSkipped.push(`urlhaus (${urlhaus.error})`);
    }
  } catch (err) {
    urlhaus.error = err instanceof Error ? err.message : String(err);
    sourcesSkipped.push(`urlhaus (${urlhaus.error})`);
  } finally {
    clearTimeout(timer);
  }

  return {
    virusTotal,
    urlhaus,
    sourcesUsed,
    sourcesSkipped,
  };
}
