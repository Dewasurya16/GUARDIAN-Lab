export type MerchantMatch = "match" | "partial" | "mismatch";

const BUSINESS_PREFIXES = new Set(["pt", "cv", "ud", "tbk"]);

function words(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !BUSINESS_PREFIXES.has(word));
}

/** Compares the merchant the payer expects with the name stored inside the QRIS payload. */
export function matchMerchant(expected: string, actual: string): MerchantMatch | null {
  if (expected.trim().length < 3) return null;
  const wanted = words(expected);
  const found = words(actual);
  if (wanted.length === 0 || found.length === 0) return "mismatch";
  if (wanted.join("") === found.join("")) return "match";
  const shared = wanted.filter((word) => found.includes(word)).length;
  return shared / Math.min(wanted.length, found.length) >= 0.5 ? "partial" : "mismatch";
}
