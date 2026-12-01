import type {
  ApprovalStatus,
  DataClassification,
  IncidentSeverity,
  IncidentStatus,
} from "@/lib/schemas/security";

const SEVERITY_STYLES: Record<IncidentSeverity, { label: string; className: string }> = {
  low: {
    label: "Rendah",
    className: "border-slate-600/80 bg-slate-800/80 text-slate-200",
  },
  medium: {
    label: "Sedang",
    className: "border-amber-500/45 bg-amber-950/70 text-amber-200",
  },
  high: {
    label: "Tinggi",
    className: "border-orange-500/50 bg-orange-950/70 text-orange-200",
  },
  critical: {
    label: "Kritis",
    className: "border-red-500/55 bg-red-950/75 text-red-200",
  },
};

const CLASSIFICATION_STYLES: Record<DataClassification, { label: string; className: string }> = {
  internal_sensitive: {
    label: "Internal Sensitif (Ollama)",
    className: "border-red-500/45 bg-red-950/60 text-red-200",
  },
  public_ioc: {
    label: "Publik IOC",
    className: "border-sky-500/45 bg-sky-950/60 text-sky-200",
  },
};

const APPROVAL_STYLES: Record<ApprovalStatus, { label: string; className: string }> = {
  pending: {
    label: "Menunggu Keputusan",
    className: "border-amber-500/50 bg-amber-950/70 text-amber-200",
  },
  approved: {
    label: "Disetujui",
    className: "border-emerald-500/50 bg-emerald-950/70 text-emerald-200",
  },
  rejected: {
    label: "Ditolak",
    className: "border-red-500/50 bg-red-950/70 text-red-200",
  },
  expired: {
    label: "Kedaluwarsa",
    className: "border-slate-600 bg-slate-800/80 text-slate-300",
  },
};

const INCIDENT_STATUS_STYLES: Record<IncidentStatus, { label: string; className: string }> = {
  open: {
    label: "Terbuka",
    className: "border-slate-600 bg-slate-800/80 text-slate-200",
  },
  triaging: {
    label: "Triage",
    className: "border-sky-500/45 bg-sky-950/70 text-sky-200",
  },
  investigating: {
    label: "Investigasi",
    className: "border-cyan-500/45 bg-cyan-950/70 text-cyan-200",
  },
  awaiting_approval: {
    label: "Menunggu Persetujuan",
    className: "border-amber-500/50 bg-amber-950/70 text-amber-200",
  },
  contained: {
    label: "Terkendali",
    className: "border-teal-500/50 bg-teal-950/70 text-teal-200",
  },
  resolved: {
    label: "Selesai",
    className: "border-emerald-500/50 bg-emerald-950/70 text-emerald-200",
  },
  false_positive: {
    label: "False Positive",
    className: "border-slate-600 bg-slate-900 text-slate-300",
  },
};

export function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  const style = SEVERITY_STYLES[severity];
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${style.className}`}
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
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${style.className}`}
    >
      {style.label}
    </span>
  );
}

export function ApprovalStatusBadge({ status }: { status: ApprovalStatus }) {
  const style = APPROVAL_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${style.className}`}
    >
      {style.label}
    </span>
  );
}

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const style = INCIDENT_STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${style.className}`}
    >
      {style.label}
    </span>
  );
}
