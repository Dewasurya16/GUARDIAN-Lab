import type { IocVerdict } from "@/lib/schemas/security";
import type { ScanSummaryModule } from "./summarize";

export const SCAN_MODULE_LABEL: Record<ScanSummaryModule, string> = {
  identity_osint: "OSINT Identitas",
  osint_phishing: "Phishing & Email",
  qr_phishing: "QR Phishing",
  malware_scan: "Malware",
  web_security: "Web Security",
  os_hardening: "OS Hardening",
  data_breach: "Data Breach",
  network_anomaly: "Anomali Jaringan",
  other: "Lainnya",
};

export const VERDICT_LABEL: Record<IocVerdict, string> = {
  malicious: "Berbahaya",
  suspicious: "Mencurigakan",
  benign: "Aman",
  unknown: "Belum diketahui",
};

export function formatScanTime(iso: string | null): string {
  if (!iso) return "Belum selesai";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Belum selesai";
  return date.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}
