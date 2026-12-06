import crypto from "node:crypto";
import type { ScanSeverity, ScanSummary } from "@/features/scan-history/summarize";
import type { IncidentStatus, SecurityModule } from "@/lib/schemas/security";

export type CaseStatus = "open" | "investigating" | "resolved" | "false_positive";

export const CASE_STATUSES: readonly CaseStatus[] = ["open", "investigating", "resolved", "false_positive"];
export const ACTIVE_CASE_STATUSES: readonly IncidentStatus[] = ["open", "investigating"];

export interface CaseRecord {
  id: string;
  code: string;
  title: string;
  indicator: string | null;
  severity: ScanSeverity;
  // Rows created before cases existed may still carry triaging, awaiting_approval or contained.
  status: IncidentStatus;
  sourceModule: SecurityModule;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  /** Who opened the case; null for cases the worker filed or rows from before ownership existed. */
  createdBy?: string | null;
}

export interface CaseTimelineItem {
  at: string;
  kind: "scan" | "status" | "created";
  scanJobId?: string;
  summary?: ScanSummary;
  status?: IncidentStatus;
  note?: string;
  actorId?: string | null;
}

export interface CreateCaseInput {
  title: string;
  indicator: string | null;
  severity: ScanSeverity;
  sourceModule: SecurityModule;
  actorId: string | null;
}

export interface CasesRepository {
  findActiveByIndicator(indicator: string): Promise<CaseRecord | null>;
  /** Throws CaseConflictError when another active case already holds the indicator. */
  create(input: CreateCaseInput): Promise<CaseRecord>;
  attachScan(caseId: string, scanJobId: string, actorId: string | null): Promise<void>;
  /** Only ever raises the severity. */
  raiseSeverity(caseId: string, severity: ScanSeverity): Promise<void>;
  /** `visibleTo` limits the list to cases that user opened or holds a scan in (spec R1 for cases). */
  list(filters: { status?: CaseStatus; limit: number; visibleTo?: string }): Promise<CaseRecord[]>;
  /** True when the user opened the case or one of their scans is attached to it. */
  isVisibleTo(caseId: string, userId: string): Promise<boolean>;
  get(id: string): Promise<{ case: CaseRecord; timeline: CaseTimelineItem[] } | null>;
  /** Throws CaseNotFoundError or CaseTransitionError. */
  updateStatus(id: string, next: CaseStatus, note: string | null, actorId: string): Promise<CaseRecord>;
  findScan(scanJobId: string): Promise<{ id: string; caseId: string | null; requestedBy: string | null; summary: ScanSummary } | null>;
  /** Open or investigating cases, and how many of those are critical. */
  countActive(): Promise<{ active: number; critical: number }>;
  /** Case codes keyed by case id; unknown ids are left out. */
  codesByIds(ids: string[]): Promise<Record<string, string>>;
}

export class CaseConflictError extends Error {
  constructor(readonly indicator: string) {
    super(`Kasus aktif untuk indikator ${indicator} sudah ada.`);
    this.name = "CaseConflictError";
  }
}

export class CaseTransitionError extends Error {
  constructor(readonly from: IncidentStatus, readonly to: CaseStatus) {
    super(`Status kasus tidak bisa diubah dari ${from} ke ${to}.`);
    this.name = "CaseTransitionError";
  }
}

export class CaseNotFoundError extends Error {
  constructor(readonly id: string) {
    super("Kasus tidak ditemukan.");
    this.name = "CaseNotFoundError";
  }
}

const TERMINAL: readonly IncidentStatus[] = ["resolved", "false_positive"];

export function isTerminalStatus(status: IncidentStatus): boolean {
  return TERMINAL.includes(status);
}

/** Legacy non-terminal statuses move like `open`; terminal ones never move. */
export function allowedNextStatuses(from: IncidentStatus): CaseStatus[] {
  if (isTerminalStatus(from)) return [];
  if (from === "investigating") return ["resolved", "false_positive"];
  return ["investigating", "resolved", "false_positive"];
}

export function canTransition(from: IncidentStatus, to: CaseStatus): boolean {
  return allowedNextStatuses(from).includes(to);
}

export function requiresNote(to: CaseStatus): boolean {
  return to === "resolved" || to === "false_positive";
}

const SEVERITY_RANK: Record<ScanSeverity, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export function higherSeverity(a: ScanSeverity, b: ScanSeverity): ScanSeverity {
  return SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a;
}

const BASE32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** KS-YYYYMMDD-XXXX, date in UTC. */
export function generateCaseCode(now: Date = new Date()): string {
  const date = now.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Array.from(crypto.randomBytes(4), (byte) => BASE32[byte % BASE32.length]).join("");
  return `KS-${date}-${suffix}`;
}

export function toCaseSourceModule(module: ScanSummary["module"]): SecurityModule {
  if (module === "qr_phishing") return "web_security";
  if (module === "identity_osint" || module === "data_breach") return "osint_phishing";
  if (module === "other") return "network_anomaly";
  return module;
}
