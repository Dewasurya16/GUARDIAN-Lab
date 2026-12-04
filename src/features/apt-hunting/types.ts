export type IndicatorKind = "ip" | "domain" | "url" | "hash";
export type HuntSourceId = "threatfox" | "urlhaus" | "urlscan" | "virustotal" | "abuseipdb";
export type SourceState = "ok" | "empty" | "skipped" | "unconfigured" | "limited" | "error";
export interface HuntSourceConfig { id: HuntSourceId; name: string; ready: boolean; note: string; }
export interface HuntSourceStatus {
  id: string; name: string; state: SourceState; message: string;
  checkedAt: string; cached?: boolean; fetchedAt?: string;
}
export interface AptOrigin { sheet: string; cell: string; raw: string; actorLabel: string; }
export interface AptRecord extends AptOrigin {
  actorId: string; actorName: string; kind: IndicatorKind; declaredType: string;
}
export interface AptSnapshot {
  schemaVersion: number; sourceName: string; sourceSha256: string;
  importedAt: string; observedAt: null; records: AptRecord[];
  quarantine: (AptOrigin & { reason: string })[];
}
export interface AptMatch {
  actorId: string; actorName: string; indicator: string; kind: IndicatorKind;
  relation: "direct" | "url_host" | "dns_resolution" | "payload_hash";
  matchType: "exact" | "url_scheme_unknown";
  origins: AptOrigin[]; observedAt: string | null; sourceId: string;
  context: { description: string; references: { title: string; url: string }[];
    techniques: { id: string; name: string; url: string }[];
    attackGroupId?: string; attackModified?: string; attackSnapshot?: string; };
}
export interface HuntEvidence {
  id: string; sourceId: string; indicator: string; relation: string;
  summary: string; observedAt: string | null; fetchedAt: string; referenceUrl?: string;
  payloadHashes?: string[];
  /** Malware family label from the source (ThreatFox). A family label is not an APT identity. */
  malwareFamily?: string;
}
export interface HuntReport {
  checkedAt: string; target: string; targetKind: IndicatorKind;
  reputation: "reported_malicious" | "needs_review" | "no_reports" | "unavailable";
  reputationMessage: string; aptMatches: AptMatch[]; evidence: HuntEvidence[];
  sourceStatus: HuntSourceStatus[]; limitations: string[];
  dataset: { name: string; version: string; importedAt: string; observedAt: null;
    acceptedRows: number; uniquePairs: number; quarantinedRows: number; };
  analysis?: HuntAnalysis;
}

/** Categorical, not a probability. "tinggi" is never assigned automatically (see staged-hunt rules). */
export type AttributionConfidence = "rendah" | "sedang" | "tinggi";
export interface HuntStage {
  id: "seed" | "pivot" | "correlate" | "ai" | "estimate"; label: string;
  status: "done" | "partial" | "skipped" | "failed"; detail: string;
}
export interface HuntPivot { indicator: string; kind: IndicatorKind; origin: string; newAptMatches: number; reported: boolean; sources: string[] }
export interface EvidenceRef { id: string; source: string; relation: string; indicator: string; summary: string; observedAt: string | null }
export interface ActorCandidate {
  actorId: string; actorName: string; cap: AttributionConfidence;
  evidenceIds: string[]; relations: AptMatch["relation"][]; corroboratingSources: string[]; reasons: string[];
}
export interface AttributionHypothesis {
  actorId: string | null; label: string; confidence: AttributionConfidence;
  basis: "evidence" | "model_knowledge"; rationale: string; evidenceIds: string[]; counterEvidence: string[];
  /** Set when validation lowered the confidence or changed the basis the model claimed. */
  adjusted?: string;
}
export interface HuntAnalysis {
  version: "staged-hunt-v1";
  stages: HuntStage[];
  pivots: HuntPivot[];
  evidenceIndex: EvidenceRef[];
  candidates: ActorCandidate[];
  malwareFamilies: string[];
  ai: { status: "completed" | "unavailable" | "skipped"; message: string; provider?: string; model?: string;
    summary?: string; hypotheses: AttributionHypothesis[]; gaps: string[]; nextSteps: string[] };
  estimate: { actorId: string | null; label: string; confidence: AttributionConfidence;
    basis: "ai_validated" | "deterministic" | "none"; rationale: string; evidenceIds: string[] };
}
