/**
 * Origins the browser may legitimately be on for this request.
 * `request.url` alone is unreliable: with `next dev -H 0.0.0.0` it is always http://0.0.0.0:<port>, and
 * behind a proxy/tunnel it is the internal address. The Host / X-Forwarded-Host header carries the address
 * the browser actually used.
 *
 * Note: matching against Host does not stop DNS rebinding by itself; the routes using this also require a
 * session cookie (bound to the real host) or a bearer token, which a rebinding page cannot present.
 */
const firstValue = (value: string | null) => value?.split(",", 1)[0]?.trim().toLowerCase() ?? "";
const isPlainHost = (host: string) => /^[a-z0-9.\-[\]:]+$/.test(host);

export function requestOrigins(request: Request): string[] {
  const first = firstValue;
  const origins = new Set<string>();
  let urlProto = "http";
  try { const url = new URL(request.url); origins.add(url.origin.toLowerCase()); urlProto = url.protocol.replace(":", ""); } catch { /* ignore */ }
  const proto = first(request.headers.get("x-forwarded-proto")) || urlProto;
  for (const host of [first(request.headers.get("x-forwarded-host")), first(request.headers.get("host"))]) {
    if (host && isPlainHost(host) && (proto === "http" || proto === "https")) origins.add(`${proto}://${host}`);
  }
  return [...origins];
}

/**
 * The origin the visitor used, for building absolute redirects. Next.js standalone builds request.url
 * from its bind address (https://localhost:3000 in production), so a URL built from it leaked the
 * internal origin. A configured public URL (APP_URL) wins, so a client-supplied Host cannot steer the
 * redirect; a local one (the dev default) is skipped so LAN testing still uses the host in use. Without
 * it, X-Forwarded-Host, then Host, carry the public address; malformed values are ignored.
 */
export function publicOrigin(request: Request, configuredUrl?: string): string {
  try {
    const configured = configuredUrl ? new URL(configuredUrl) : null;
    const local = configured && ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(configured.hostname);
    if (configured && !local && (configured.protocol === "https:" || configured.protocol === "http:")) {
      return configured.origin;
    }
  } catch { /* fall through to the request headers */ }

  let fallback: URL | null = null;
  try { fallback = new URL(request.url); } catch { /* ignore */ }
  const proto = firstValue(request.headers.get("x-forwarded-proto")) || fallback?.protocol.replace(":", "") || "http";
  if (proto === "http" || proto === "https") {
    for (const host of [firstValue(request.headers.get("x-forwarded-host")), firstValue(request.headers.get("host"))]) {
      if (host && isPlainHost(host)) return `${proto}://${host}`;
    }
  }
  return fallback?.origin ?? "http://localhost";
}

/** Same-origin check for state-changing API calls. Requests without Origin (non-browser clients) pass. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  return requestOrigins(request).includes(origin.replace(/\/$/, "").toLowerCase());
}
