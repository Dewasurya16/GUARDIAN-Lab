export type Severity = "kritis" | "tinggi" | "sedang" | "rendah";
export const SEVERITIES: Severity[] = ["kritis", "tinggi", "sedang", "rendah"];

export type BreachSearchMode = "osintcat" | "lunar";
export type SourceId = "breach_db" | "stealer_logs" | "lunar_infostealer";
export type SourceStatus = "berhasil" | "tidak_ada_hasil" | "diproses" | "akses_ditolak" | "kuota_habis" | "gangguan" | "belum_dikonfigurasi";
/** `unreadable`: rows of this source that could not be read (set by buildBreachReport; any makes the result incomplete). */
export interface SourceResult { id: SourceId; status: SourceStatus; message: string; records: number; unreadable?: number }

export type DataType = "email" | "username" | "kata_sandi" | "hash" | "nama" | "telepon" | "alamat" | "tanggal_lahir" | "ip" | "nik" | "lainnya";
export type HashType = "bcrypt" | "md5" | "sha1" | "sha256" | "lainnya";

/** Server-only. Holds the plaintext password; never serialized to a client. */
export interface LeakRecord {
  source: Exclude<SourceId, "lunar_infostealer">;
  account: string;
  name?: string;
  password?: string;
  hashType?: HashType;
  phone?: string;
  dataTypes: DataType[];
  system?: string;
  origin?: string;
  date?: string;
}

export interface BreachFinding {
  account: string;
  name?: string;
  severity: Severity;
  dataTypes: DataType[];
  password?: { masked: string; length: number; sharedWith: number };
  hashTypes: HashType[];
  phoneMasked?: string;
  systems: string[];
  sources: string[];
  lastSeen?: string;
  actions: string[];
}

export interface BreachReport {
  id: string;
  domain: string;
  demo: boolean;
  searchedAt: string;
  sources: SourceResult[];
  findings: BreachFinding[];
  counts: Record<Severity, number>;
  conclusion: string;
  complete: boolean;
  generalActions: string[];
  capped: boolean;
  /** Set on the print copy only (reportForPrint): findings before trimming, and each severity's actions over all of them. */
  totalFindings?: number;
  severityActions?: Partial<Record<Severity, string[]>>;
}

/** sessionStorage key that hands the current report to the printable page (/report/data-breach). */
export const BREACH_REPORT_STORAGE_KEY = "guardian:data-breach-report";

export const DATA_TYPE_LABEL: Record<DataType, string> = {
  email: "email", username: "username", kata_sandi: "kata sandi", hash: "hash kata sandi", nama: "nama",
  telepon: "telepon", alamat: "alamat", tanggal_lahir: "tanggal lahir", ip: "alamat IP", nik: "NIK", lainnya: "data lain",
};

export const SEVERITY_LABEL: Record<Severity, string> = { kritis: "Kritis", tinggi: "Tinggi", sedang: "Sedang", rendah: "Rendah" };

export const SOURCE_LABEL: Record<SourceId, string> = {
  breach_db: "Database kebocoran", stealer_logs: "Log infostealer", lunar_infostealer: "Log infostealer (Lunar) — agregat",
};

export const STATUS_LABEL: Record<SourceStatus, string> = {
  berhasil: "berhasil", tidak_ada_hasil: "tidak ada hasil", akses_ditolak: "akses ditolak",
  diproses: "sedang diproses", kuota_habis: "kuota habis", gangguan: "gangguan", belum_dikonfigurasi: "belum dikonfigurasi",
};
