import { parse } from "tldts";

export const MAX_OFFICIAL_DOMAINS = 200;

export type DomainCheck =
  | { status: "official"; official: string }
  | { status: "imitation"; official: string; reason: string }
  | { status: "unlisted" };

function split(hostname: string) {
  const parsed = parse(hostname, { allowPrivateDomains: true });
  if (parsed.isIp || !parsed.domain || !parsed.domainWithoutSuffix) return null;
  return { host: parsed.hostname ?? hostname, domain: parsed.domain, label: parsed.domainWithoutSuffix };
}

/** Accepts "contoh.go.id", "www.contoh.go.id" or a full link and returns the registered domain. */
export function normalizeDomain(input: string): string | null {
  return split(input.trim().toLowerCase())?.domain ?? null;
}

/** Collapses character swaps that look alike on a phone screen. */
function skeleton(label: string): string {
  return label
    .replace(/-/g, "")
    .replace(/rn/g, "m")
    .replace(/vv/g, "w")
    .replace(/0/g, "o")
    .replace(/[1i]/g, "l")
    .replace(/3/g, "e")
    .replace(/5/g, "s");
}

/** Edit distance where swapping two neighbouring characters counts once. */
function distance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, rows[i - 2]![j - 2]! + 1);
      }
      rows[i]![j] = best;
    }
  }
  return rows[a.length]![b.length]!;
}

function imitationReason(
  target: { host: string; label: string },
  official: { domain: string; label: string },
): string | null {
  if (`.${target.host}.`.includes(`.${official.domain}.`)) {
    return `Alamat resmi ${official.domain} ditempel di depan domain lain.`;
  }
  if (target.label === official.label) return "Namanya sama, tetapi akhiran domainnya berbeda.";
  if (skeleton(target.label) === skeleton(official.label)) {
    return "Huruf diganti dengan karakter yang tampak mirip.";
  }
  // Short names collide by chance, so tolerance grows with length.
  const allowed = official.label.length >= 10 ? 2 : official.label.length >= 6 ? 1 : 0;
  if (distance(target.label, official.label) <= allowed) {
    return "Ejaannya hanya berbeda sedikit.";
  }
  const words = target.host.split(/[.-]/);
  if (official.label.length >= 4 && words.includes(official.label)) {
    return `Memakai nama "${official.label}" di alamat yang bukan milik situs resmi.`;
  }
  return null;
}

/** Returns null when there is nothing to compare: no list, or a target without a domain name. */
export function checkDomain(url: string, officialDomains: string[]): DomainCheck | null {
  if (officialDomains.length === 0) return null;
  let target: ReturnType<typeof split>;
  try {
    target = split(new URL(url).hostname);
  } catch {
    return null;
  }
  if (!target) return null;
  if (officialDomains.includes(target.domain)) return { status: "official", official: target.domain };

  for (const entry of officialDomains) {
    const official = split(entry);
    if (!official) continue;
    const reason = imitationReason(target, official);
    if (reason) return { status: "imitation", official: official.domain, reason };
  }
  return { status: "unlisted" };
}
