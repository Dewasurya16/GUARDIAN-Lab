import { parse } from "tldts";

export interface LinkAnatomy {
  protocol: string;
  isSecure: boolean;
  /** Includes the trailing dot so the parts can be rendered back to back. */
  subdomain: string;
  /** The part that decides who owns the site. */
  domain: string;
  port: string;
  rest: string;
  cautions: string[];
}

export function analyzeLink(raw: string): LinkAnatomy | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  const parsed = parse(url.hostname, { allowPrivateDomains: true });
  const domain = parsed.isIp ? url.hostname : (parsed.domain ?? url.hostname);
  const subdomain = !parsed.isIp && parsed.subdomain ? `${parsed.subdomain}.` : "";
  const isSecure = url.protocol === "https:";

  const cautions: string[] = [];
  if (!isSecure) cautions.push("Memakai HTTP tanpa enkripsi, data bisa disadap.");
  if (parsed.isIp) cautions.push("Memakai alamat IP, bukan nama domain.");
  if (url.username || url.password) {
    cautions.push("Ada tanda @ di alamat: nama sebelum @ bukan situs yang dibuka.");
  }
  if (url.hostname.includes("xn--")) {
    cautions.push("Domain punycode: huruf asing bisa meniru nama situs resmi.");
  }
  if (subdomain.split(".").length > 2) {
    cautions.push(`Subdomain berlapis. Pemilik situs sebenarnya adalah ${domain}.`);
  }

  return {
    protocol: `${url.protocol}//`,
    isSecure,
    subdomain,
    domain,
    port: url.port ? `:${url.port}` : "",
    rest: `${url.pathname === "/" ? "" : url.pathname}${url.search}${url.hash}`,
    cautions,
  };
}
