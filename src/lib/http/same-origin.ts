/**
 * Origins the browser may legitimately be on for this request.
 * `request.url` alone is unreliable: with `next dev -H 0.0.0.0` it is always http://0.0.0.0:<port>, and
 * behind a proxy/tunnel it is the internal address. The Host / X-Forwarded-Host header carries the address
 * the browser actually used.
 *
 * Note: matching against Host does not stop DNS rebinding by itself; the routes using this also require a
 * session cookie (bound to the real host) or a bearer token, which a rebinding page cannot present.
 */
export function requestOrigins(request: Request): string[] {
  const first = (value: string | null) => value?.split(",", 1)[0]?.trim().toLowerCase() ?? "";
  const origins = new Set<string>();
  let urlProto = "http";
  try { const url = new URL(request.url); origins.add(url.origin.toLowerCase()); urlProto = url.protocol.replace(":", ""); } catch { /* ignore */ }
  const proto = first(request.headers.get("x-forwarded-proto")) || urlProto;
  for (const host of [first(request.headers.get("x-forwarded-host")), first(request.headers.get("host"))]) {
    if (host && /^[a-z0-9.\-[\]:]+$/.test(host) && (proto === "http" || proto === "https")) origins.add(`${proto}://${host}`);
  }
  return [...origins];
}

/** Same-origin check for state-changing API calls. Requests without Origin (non-browser clients) pass. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  return requestOrigins(request).includes(origin.replace(/\/$/, "").toLowerCase());
}
