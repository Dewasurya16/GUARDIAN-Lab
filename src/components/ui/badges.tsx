import type {
  ApprovalStatus,
  DataClassification,
  IncidentSeverity,
  IncidentStatus,
} from "@/lib/schemas/security";

const SEVERITY_STYLES: Record<IncidentSeverity, { label: string; className: string }> = {
  low: {
    label: "Rendah",
    className: "border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]",
  },
  medium: {
    label: "Sedang",
    className: "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  },
  high: {
    label: "Tinggi",
    className: "border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] text-[var(--accent-tint-text)]",
  },
  critical: {
    label: "Kritis",
    className: "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
  },
};

const CLASSIFICATION_STYLES: Record<DataClassification, { label: string; className: string }> = {
  internal_sensitive: {
    label: "Internal Sensitif (Ollama)",
    className: "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
  },
  public_ioc: {
    label: "Publik IOC",
    className: "border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]",
  },
};

const APPROVAL_STYLES: Record<ApprovalStatus, { label: string; className: string }> = {
  pending: {
    label: "Menunggu Keputusan",
    className: "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  },
  approved: {
    label: "Disetujui",
    className: "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] text-[var(--status-safe-text)]",
  },
  rejected: {
    label: "Ditolak",
    className: "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
  },
  expired: {
    label: "Kedaluwarsa",
    className: "border-hairline bg-tag text-stone",
  },
};

const INCIDENT_STATUS_STYLES: Record<IncidentStatus, { label: string; className: string }> = {
  open: {
    label: "Terbuka",
    className: "border-hairline bg-tag text-ink",
  },
  triaging: {
    label: "Triage",
    className: "border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] text-[var(--accent-tint-text)]",
  },
  investigating: {
    label: "Investigasi",
    className: "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  },
  awaiting_approval: {
    label: "Menunggu Persetujuan",
    className: "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  },
  contained: {
    label: "Terkendali",
    className: "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] text-[var(--status-safe-text)]",
  },
  resolved: {
    label: "Selesai",
    className: "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] text-[var(--status-safe-text)]",
  },
  false_positive: {
    label: "False Positive",
    className: "border-hairline bg-tag text-stone",
  },
};

export function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  const style = SEVERITY_STYLES[severity];
  return (
    <span
      className={`font-mono-data inline-flex items-center whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${style.className}`}
    >
      {style.label}
    </span>
  );
}

export function ClassificationBadge({
  classification,
}: {
  classification: DataClassification;
}) {
  const style = CLASSIFICATION_STYLES[classification];
  return (
    <span
      className={`font-mono-data inline-flex items-center whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${style.className}`}
    >
      {style.label}
    </span>
  );
}

export function ApprovalStatusBadge({ status }: { status: ApprovalStatus }) {
  const style = APPROVAL_STYLES[status];
  return (
    <span
      className={`font-mono-data inline-flex items-center whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${style.className}`}
    >
      {style.label}
    </span>
  );
}

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const style = INCIDENT_STATUS_STYLES[status];
  return (
    <span
      className={`font-mono-data inline-flex items-center whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${style.className}`}
    >
      {style.label}
    </span>
  );
}
