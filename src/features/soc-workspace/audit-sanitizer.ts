const SENSITIVE_KEY_PATTERN =
  /(token|password|secret|authorization|cookie|apikey|api_key|servicerole|service_role|credential|rawpayload|raw_payload|rawbody|raw_body)/i;

const MAX_STRING_LENGTH = 500;
const MAX_DEPTH = 5;

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) {
    return "[TRUNCATED_DEPTH]";
  }

  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return value.length > MAX_STRING_LENGTH
      ? `${value.slice(0, MAX_STRING_LENGTH)}...[TRUNCATED]`
      : value;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((entry) => sanitizeValue(entry, depth + 1));
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitizeValue(entry, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

/**
 * Recursively redacts credentials, tokens, and raw sensitive payloads before
 * storing metadata into immutable `audit_logs`.
 */
export function sanitizeAuditMetadata(
  metadata: Record<string, unknown>,
): Record<string, unknown> {
  return sanitizeValue(metadata, 0) as Record<string, unknown>;
}
