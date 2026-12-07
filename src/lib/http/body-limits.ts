/**
 * Request body limits for the API (review finding T6). Route handlers have no built-in body limit, so the
 * middleware refuses oversized or unmeasurable bodies from their headers, and routes that read large bodies read
 * them through `readLimitedBody`. Edge-safe: imported by the middleware.
 */

const MIB = 1024 * 1024;

/** Largest sample the malware scanner accepts (analysed in memory). */
export const MALWARE_UPLOAD_LIMIT_BYTES = 25 * MIB;
export const DEFAULT_API_BODY_LIMIT_BYTES = MIB;

/** Routes that legitimately take more than the default, longest prefix first. */
const PATH_LIMITS: readonly (readonly [prefix: string, bytes: number])[] = [
  // The file plus multipart boundaries and form fields.
  ["/api/modules/malware", MALWARE_UPLOAD_LIMIT_BYTES + MIB],
  // A PDF report of up to 5 MB, base64 encoded inside JSON.
  ["/api/email/report", 8 * MIB],
];

const BODYLESS_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function apiBodyLimit(pathname: string): number {
  for (const [prefix, bytes] of PATH_LIMITS) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return bytes;
  }
  return DEFAULT_API_BODY_LIMIT_BYTES;
}

export interface BodyHeaderIssue {
  status: 411 | 413;
  code: "LENGTH_REQUIRED" | "PAYLOAD_TOO_LARGE";
  message: string;
}

/**
 * Decides from the headers alone. Node reads exactly Content-Length bytes, so a declared length within the
 * limit bounds the body; a chunked body has no declared length and is refused.
 */
export function checkRequestBodyHeaders(input: {
  method: string;
  pathname: string;
  contentLength: string | null;
  transferEncoding: string | null;
}): BodyHeaderIssue | null {
  if (!input.pathname.startsWith("/api/") || BODYLESS_METHODS.has(input.method.toUpperCase())) return null;
  const declared = input.contentLength === null || input.contentLength.trim() === "" ? null : Number(input.contentLength);
  if (declared === null) {
    if (input.transferEncoding?.toLowerCase().includes("chunked")) {
      return { status: 411, code: "LENGTH_REQUIRED", message: "Permintaan harus menyertakan Content-Length." };
    }
    return null;
  }
  if (!Number.isFinite(declared) || declared < 0) {
    return { status: 411, code: "LENGTH_REQUIRED", message: "Content-Length tidak valid." };
  }
  const limit = apiBodyLimit(input.pathname);
  if (declared > limit) {
    return {
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: `Ukuran data melebihi batas ${Math.round(limit / MIB)} MB untuk permintaan ini.`,
    };
  }
  return null;
}

export type LimitedBody =
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; reason: "too_large" | "unreadable" };

/** Reads at most `maxBytes` of the body and stops as soon as the stream passes the limit. */
export async function readLimitedBody(request: Request, maxBytes: number): Promise<LimitedBody> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await request.body?.cancel().catch(() => undefined);
    return { ok: false, reason: "too_large" };
  }
  if (!request.body) return { ok: true, bytes: new Uint8Array(0) };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "unreadable" };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}
