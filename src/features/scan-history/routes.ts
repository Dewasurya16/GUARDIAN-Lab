import type { ScanSummaryModule } from "./summarize";

export const FEATURE_HISTORY_PAGE_SIZE = 10;

export const FEATURE_HISTORY_ORDER: readonly ScanSummaryModule[] = [
  "identity_osint",
  "osint_phishing",
  "qr_phishing",
  "malware_scan",
  "web_security",
  "os_hardening",
  "data_breach",
  "network_anomaly",
  "other",
];

const FEATURE_WORKSPACE_PATH: Record<ScanSummaryModule, string> = {
  identity_osint: "/dashboard/modules/osint",
  osint_phishing: "/dashboard/modules/phishing",
  qr_phishing: "/dashboard/qr-phising",
  malware_scan: "/dashboard/modules/malware-scan",
  web_security: "/dashboard/modules/web-security",
  os_hardening: "/dashboard/modules/os-hardening",
  data_breach: "/dashboard/modules/data-breach",
  network_anomaly: "/dashboard/modules/network-anomaly",
  other: "/dashboard",
};

export const FEATURE_HISTORY_DESCRIPTION: Record<ScanSummaryModule, string> = {
  identity_osint: "Penelusuran username, email, nomor telepon, dan graf keterkaitan publik.",
  osint_phishing: "Pemeriksaan tautan tiruan, domain mencurigakan, serta autentikasi header email.",
  qr_phishing: "Dekode kode QR dan QRIS dari kamera, gambar, atau PDF beserta reputasi domain.",
  malware_scan: "Analisis biner statis, SHA-256, MalwareBazaar, dan multi-engine VirusTotal.",
  web_security: "Audit pasif OWASP HTTP headers, SSL/TLS, reputasi IOC, dan cek massal.",
  os_hardening: "Audit konfigurasi Linux/Windows Server berbasis CIS Benchmark dan CVE OSV.dev.",
  data_breach: "Pemantauan kebocoran kredensial tersamarkan dan eksposur infostealer domain.",
  network_anomaly: "Pemeriksaan anomali trafik dan telemetri jaringan internal.",
  other: "Riwayat pemindaian lain yang tercatat pada sistem.",
};

export function featureWorkspacePath(module: ScanSummaryModule): string {
  return FEATURE_WORKSPACE_PATH[module];
}

export function scanDetailHref(module: ScanSummaryModule, jobId: string): string {
  const base = featureWorkspacePath(module);
  if (base === "/dashboard") return base;
  return `${base}?scan=${encodeURIComponent(jobId)}`;
}

export interface FeatureGroup<T> {
  module: ScanSummaryModule;
  rows: T[];
}

export function groupRowsByFeature<T extends { summary: { module: ScanSummaryModule } }>(
  rows: readonly T[],
): FeatureGroup<T>[] {
  const buckets = new Map<ScanSummaryModule, T[]>();
  for (const row of rows) {
    const key = row.summary.module;
    const list = buckets.get(key);
    if (list) list.push(row);
    else buckets.set(key, [row]);
  }
  return FEATURE_HISTORY_ORDER.flatMap((module) => {
    const list = buckets.get(module);
    return list && list.length > 0 ? [{ module, rows: list }] : [];
  });
}

export interface PaginatedSlice<T> {
  items: T[];
  page: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  total: number;
}

export function paginateSlice<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize: number = FEATURE_HISTORY_PAGE_SIZE,
): PaginatedSlice<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const page = Math.min(Math.max(1, Math.floor(requestedPage || 1)), totalPages);
  if (total === 0) {
    return { items: [], page: 1, totalPages: 1, startIndex: 0, endIndex: 0, total: 0 };
  }
  const offset = (page - 1) * safeSize;
  const sliced = items.slice(offset, offset + safeSize);
  return {
    items: sliced,
    page,
    totalPages,
    startIndex: offset + 1,
    endIndex: offset + sliced.length,
    total,
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readScanIdFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get("scan")?.trim() ?? "";
  return UUID_PATTERN.test(raw) ? raw : null;
}
