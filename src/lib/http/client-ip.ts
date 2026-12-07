import { isIP } from "node:net";

/**
 * The caller's address for rate limits and the audit log's INET column.
 * Anything that is not a valid IP becomes null, so a forged header can never break the insert.
 */
export function extractClientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  const candidate = forwarded?.split(",", 1)[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "";
  return candidate && isIP(candidate) ? candidate : null;
}
