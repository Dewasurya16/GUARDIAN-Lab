import type { IocVerdict } from "@/lib/schemas/security";

export const QR_HISTORY_QUEUE = "guardians-qr-phising";

export interface QrSourceResult {
  name: string;
  /** `inactive` means the API key is not configured, so nothing was asked. */
  status: "flagged" | "clean" | "no_record" | "error" | "inactive";
  detail: string;
}

export interface QrLinkReport {
  inputUrl: string;
  finalUrl: string;
  verdict: IocVerdict;
  riskScore: number;
  findings: Array<{ id: string; severity: string; title: string; detail: string }>;
  redirects: Array<{ url: string; statusCode: number | null; blocked: boolean }>;
  domainAgeDays: number | null;
  registrar: string | null;
  sources: QrSourceResult[];
  scannedAt: string;
}
