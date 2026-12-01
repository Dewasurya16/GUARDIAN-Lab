import type { IncidentSeverity } from "@/lib/schemas/security";

export type SiemProvider = "wazuh" | "opensearch";

export interface NetworkAnomalyQuery {
  incidentId?: string;
  siemProvider: SiemProvider;
  /** SIEM telemetry is always classified `internal_sensitive` and locked to local Ollama. */
  classification: "internal_sensitive";
  timeRangeStartIso: string;
  timeRangeEndIso: string;
  sourceIp?: string;
  destinationIp?: string;
  agentName?: string;
  ruleIds?: string[];
  limit: number;
}

export interface SiemAlertRecord {
  alertId: string;
  timestamp: string;
  provider: SiemProvider;
  ruleId: string;
  ruleDescription: string;
  severity: IncidentSeverity;
  sourceIp?: string;
  destinationIp?: string;
  agentName?: string;
  mitreTechniques: string[];
  rawSummary: Record<string, unknown>;
}

export interface NetworkAnomalyCorrelationResult {
  provider: SiemProvider;
  totalMatched: number;
  alerts: SiemAlertRecord[];
  suspectedLateralMovement: boolean;
  correlatedAt: string;
}

export interface NetworkAnomalyConnectorPort {
  fetchAlerts(query: NetworkAnomalyQuery): Promise<NetworkAnomalyCorrelationResult>;
}
