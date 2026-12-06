"use client";

import Link from "next/link";
import React, { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { DeepLinkScanNotice } from "@/components/scan-history/deep-link-banner";
import {
  ModuleVisualStage,
  type ModuleStageState,
} from "@/components/three/module-visual-stage";
import { ButtonSpinner, ErrorStatePanel } from "@/components/ui/state-views";
import { PrefillNotice, useAssistantPrefill } from "@/features/assistant/use-prefill";
import { assessAccountActivity } from "@/features/identity-osint/bot-score";
import { identityEdgePath, layoutIdentityGraph } from "@/features/identity-osint/graph-layout";
import { expansionKind, isExpandable, mergeExpansion } from "@/features/identity-osint/graph-merge";
import type { EvidenceLevel, IdentityNode, IdentityReport } from "@/features/identity-osint/types";
import { useDeepLinkedScan } from "@/features/scan-history/use-deep-linked-scan";
import { AccountActivityDetails, InstagramBotDetails } from "./account-analysis-panel";
import { IdentityAiPanel, reviewLabels } from "./identity-ai-panel";
import { MapsPanel } from "./places-map";
import { ProfilePanel } from "./profile-panel";
import { TrustPanel } from "./trust-panel";

const evidenceLabels: Record<EvidenceLevel, string> = {
  input: "Input analis",
  candidate: "Petunjuk / kandidat",
  published: "Dipublikasikan sumber",
  metadata: "Metadata",
};
const colors: Record<EvidenceLevel, string> = {
  input: "#94a3b8",
  candidate: "#0284c7",
  published: "#15803d",
  metadata: "#7c3aed",
};
const edgeDashes: Partial<Record<EvidenceLevel, string>> = {
  input: "2 6",
  candidate: "6 5",
};
const nodeIcons: Record<IdentityNode["kind"], string> = {
  target: "◎",
  profile: "●",
  social: "↗",
  email: "@",
  domain: "◇",
  phone_info: "☎",
  report: "⚠",
  username: "#",
  platform: "▣",
  place: "⌖",
};
const control =
  "min-h-11 rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none";

interface ExpandProps {
  onExpand?: (node: IdentityNode) => void;
  expandingId?: string | null;
  expandedIds?: Set<string>;
}

function NodeDetail({
  node,
  onExpand,
  expandingId,
  expandedIds,
}: { node: IdentityNode } & ExpandProps) {
  return (
    <div className="space-y-2 break-words text-sm">
      <p className="font-semibold text-ink">{node.label}</p>
      <p className="font-mono-data text-xs font-semibold" style={{ color: colors[node.evidence] }}>
        {evidenceLabels[node.evidence]}
      </p>
      <p className="text-stone">{node.detail}</p>
      <p className="text-xs text-stone">Sumber: {node.source}</p>
      {node.kind === "profile" ? (
        <>
          <p className="text-xs font-semibold text-terracotta">
            {(node.botAssessment ?? assessAccountActivity(node.activity)).label}
            {node.botAssessment?.score != null ? ` · ${node.botAssessment.score}/100` : ""}
          </p>
          <InstagramBotDetails detection={node.instagramBot} />
          <AccountActivityDetails activity={node.activity} />
        </>
      ) : null}
      {node.availability ? <p className="text-xs text-stone">{node.availability.reason}</p> : null}
      {node.activityStatus ? (
        <p className="text-xs text-[var(--status-warn-text)]">
          {node.activityStatus.provider}: {node.activityStatus.message}
        </p>
      ) : null}
      {node.publishedContacts?.length ? (
        <div className="space-y-1 text-xs text-ink">
          <p className="font-semibold">Kontak dipublikasikan di profil</p>
          {node.publishedContacts.map((c) => (
            <p key={`${c.kind}-${c.value}`}>
              {c.kind === "email" ? "@" : "☎"} {c.value}{" "}
              <span className="text-stone">· {c.field}</span>
            </p>
          ))}
        </div>
      ) : null}
      {node.contributors?.length ? (
        <div className="space-y-1 text-xs text-stone">
          {node.contributors.map((c, i) => (
            <p key={`${c.engine}-${i}`}>
              <a
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-terracotta underline underline-offset-2"
              >
                {c.engine}: {c.site}
              </a>
            </p>
          ))}
        </div>
      ) : null}
      {node.url ? (
        <a
          href={node.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center font-semibold text-terracotta underline underline-offset-2"
        >
          Buka sumber / profil ↗
        </a>
      ) : null}
      {onExpand && isExpandable(node) ? (
        expandedIds?.has(node.id) ? (
          <p className="text-xs font-semibold text-[var(--status-safe-text)]">
            ✓ Sudah diperluas; hasilnya tergabung di graph.
          </p>
        ) : (
          <button
            type="button"
            onClick={() => onExpand(node)}
            disabled={!!expandingId}
            className="btn-editorial-secondary inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-xs font-semibold disabled:opacity-50"
          >
            {expandingId === node.id ? <ButtonSpinner /> : null}
            {expandingId === node.id
              ? "Menelusuri..."
              : `Perluas dari ${{ username: "username", email: "email", phone: "nomor" }[expansionKind(node)]} ini`}
          </button>
        )
      ) : null}
    </div>
  );
}

export function IdentityGraph({
  report,
  onExpand,
  expandingId,
  expandedIds,
}: { report: IdentityReport } & ExpandProps) {
  const [selected, setSelected] = useState(
    () => report.nodes.find((node) => node.kind === "target")?.id ?? report.nodes[0]?.id ?? "",
  );
  const [zoom, setZoom] = useState(1);
  const { points, width, height, rootId } = layoutIdentityGraph(report.nodes, report.edges);
  const current =
    report.nodes.find((n) => n.id === selected) ?? report.nodes.find((n) => n.id === rootId);
  const relationships = current
    ? report.edges.filter((edge) => edge.from === current.id || edge.to === current.id)
    : [];

  return (
    <section
      className="module-enter rounded-lg border border-hairline bg-surface p-4 sm:p-5"
      aria-label="Graph hubungan OSINT"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-ink">Graf bukti</h2>
          <p className="font-mono-data tabular-nums text-xs text-stone">
            {report.nodes.length} node · {report.edges.length} hubungan. Pilih node untuk meninjau
            bukti atau memperluas pencarian.
          </p>
          <p className="text-xs text-stone">
            Garis putus-putus menandai input analis atau petunjuk, bukan bukti keterkaitan.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            aria-label="Perkecil graph"
            onClick={() => setZoom((z) => Math.max(0.6, z - 0.2))}
            className={`${control} min-w-11 font-mono-data font-bold`}
          >
            -
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className={`${control} font-semibold`}
          >
            Reset
          </button>
          <button
            type="button"
            aria-label="Perbesar graph"
            onClick={() => setZoom((z) => Math.min(1.8, z + 0.2))}
            className={`${control} min-w-11 font-mono-data font-bold`}
          >
            +
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-4 text-xs font-medium">
        {Object.entries(evidenceLabels)
          .filter(
            ([level]) =>
              report.nodes.some((node) => node.evidence === level) ||
              report.edges.some((edge) => edge.evidence === level),
          )
          .map(([level, label]) => (
            <span key={level} style={{ color: colors[level as EvidenceLevel] }}>
              ● {label}
            </span>
          ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div
          className="max-h-[560px] overflow-auto rounded-lg border border-hairline bg-canvas"
          tabIndex={0}
          aria-label="Area graph, dapat digulir"
        >
          <svg
            role="group"
            aria-label="Hubungan bertingkat target, akun, dan bukti publik"
            viewBox={`0 0 ${width} ${height}`}
            width={width * zoom}
            height={height * zoom}
          >
            {report.edges.map((edge, index) => {
              const start = points.get(edge.from);
              const end = points.get(edge.to);
              if (!start || !end) return null;
              const related =
                current && (edge.from === current.id || edge.to === current.id);
              return (
                <g key={`${edge.from}-${edge.to}-${index}`}>
                  <path
                    d={identityEdgePath(start, end)}
                    fill="none"
                    stroke={colors[edge.evidence]}
                    strokeOpacity={related ? 0.92 : 0.42}
                    strokeWidth={related ? 2.5 : 1.5}
                    strokeDasharray={edgeDashes[edge.evidence]}
                  >
                    <title>{edge.label}</title>
                  </path>
                </g>
              );
            })}
            {report.nodes.map((node) => {
              const point = points.get(node.id);
              if (!point) return null;
              return (
                <g
                  key={node.id}
                  transform={`translate(${point.x},${point.y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.label}, ${evidenceLabels[node.evidence]}`}
                  aria-pressed={selected === node.id}
                  onClick={() => setSelected(node.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelected(node.id);
                    }
                  }}
                  className="cursor-pointer"
                >
                  <title>{`${node.label}: ${node.detail}`}</title>
                  <circle
                    r={selected === node.id ? 26 : 21}
                    fill="var(--bg-surface)"
                    stroke={
                      node.kind === "report"
                        ? node.evidence === "published"
                          ? "#dc2626"
                          : "#d97706"
                        : node.kind === "platform"
                          ? "#ea580c"
                          : node.kind === "place"
                            ? "#16a34a"
                            : colors[node.evidence]
                    }
                    strokeWidth={selected === node.id ? 3 : 1.5}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={
                      node.kind === "report"
                        ? node.evidence === "published"
                          ? "#dc2626"
                          : "#d97706"
                        : node.kind === "platform"
                          ? "#ea580c"
                          : node.kind === "place"
                            ? "#16a34a"
                            : colors[node.evidence]
                    }
                    fontSize={13}
                  >
                    {nodeIcons[node.kind]}
                  </text>
                  <text y={40} textAnchor="middle" fill="var(--text-primary)" fontSize={12}>
                    {node.label.length > 30 ? `${node.label.slice(0, 27)}...` : node.label}
                  </text>
                  <text y={56} textAnchor="middle" fill={colors[node.evidence]} fontSize={10}>
                    {node.source}
                  </text>
                  {node.kind === "target" && report.trust ? (
                    <text y={70} textAnchor="middle" fill="var(--accent-primary)" fontSize={10}>
                      {report.trust.score !== null
                        ? `Skor kepercayaan ${report.trust.score}/100`
                        : report.trust.label}
                    </text>
                  ) : null}
                  {node.kind === "profile" ? (
                    <text y={70} textAnchor="middle" fill="var(--text-secondary)" fontSize={10}>
                      {node.botAssessment?.score != null
                        ? `Skor otomatisasi ${node.botAssessment.score}/100`
                        : "Data skor belum cukup"}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>

        <aside
          className="max-h-[560px] overflow-auto rounded-lg border border-hairline bg-canvas p-4"
          aria-live="polite"
        >
          {current ? (
            <>
              <NodeDetail
                node={current}
                onExpand={onExpand}
                expandingId={expandingId}
                expandedIds={expandedIds}
              />
              <div className="mt-4 space-y-3 border-t border-hairline pt-3">
                <h3 className="text-sm font-semibold text-ink">Hubungan &amp; bukti</h3>
                {relationships.length ? (
                  relationships.map((edge, index) => {
                    const other = report.nodes.find(
                      (node) => node.id === (edge.from === current.id ? edge.to : edge.from),
                    );
                    return (
                      <div key={index} className="space-y-1 break-words text-xs text-stone">
                        {other ? (
                          <button
                            type="button"
                            className="min-h-9 text-left font-semibold text-terracotta underline underline-offset-2"
                            onClick={() => setSelected(other.id)}
                          >
                            {other.label}
                          </button>
                        ) : null}
                        <p>{edge.label}</p>
                        <p style={{ color: colors[edge.evidence] }}>
                          {evidenceLabels[edge.evidence]}
                        </p>
                        {edge.sourceUrl && /^https?:\/\//i.test(edge.sourceUrl) ? (
                          <a
                            href={edge.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-9 items-center text-terracotta underline underline-offset-2"
                          >
                            Lihat bukti sumber ↗
                          </a>
                        ) : null}
                        {edge.checkedAt ? (
                          <p>Diperiksa {new Date(edge.checkedAt).toLocaleString("id-ID")}</p>
                        ) : null}
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-stone">Belum ada hubungan yang dicatat.</p>
                )}
              </div>
              {report.ai?.profile?.reviews
                .filter((r) => r.nodeId === current.id)
                .map((r) => (
                  <div
                    key={r.nodeId}
                    className="mt-4 border-t border-hairline pt-3 text-xs text-[var(--status-warn-text)]"
                  >
                    <p className="font-semibold">AI: {reviewLabels[r.verdict]}</p>
                    <p className="mt-1">{r.reason}</p>
                  </div>
                ))}
            </>
          ) : (
            <p className="text-sm text-stone">Belum ada node untuk ditampilkan.</p>
          )}
        </aside>
      </div>
    </section>
  );
}

function ResultDetails({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="module-enter rounded-lg border border-hairline bg-surface p-4 transition hover:border-terracotta/50"
    >
      <summary className="cursor-pointer text-sm font-semibold text-ink">{title}</summary>
      {open ? <div className="mt-4 space-y-3">{children}</div> : null}
    </details>
  );
}

function deriveIdentityStageState(
  loading: boolean,
  report: IdentityReport | null,
): { state: ModuleStageState; label?: string; metric?: string } {
  if (loading) return { state: "scanning", label: "MENELUSURI JEJAK AKUN..." };
  if (!report) return { state: "idle" };
  const verdict = report.trust?.verdict;
  const scoreText =
    report.trust?.score != null ? `Skor ${report.trust.score}/100` : `${report.nodes.length} node`;
  if (verdict === "scam_indication") {
    return { state: "danger", label: "INDIKASI PENIPUAN", metric: scoreText };
  }
  if (verdict === "bot_indication" || verdict === "needs_review") {
    return { state: "warn", label: "PERLU TINJAUAN LANJUT", metric: scoreText };
  }
  if (verdict === "valid") {
    return { state: "safe", label: "PROFIL TERVERIFIKASI", metric: scoreText };
  }
  return { state: "idle", label: `${report.nodes.length} NODE DITEMUKAN`, metric: scoreText };
}

export function IdentityWorkspace() {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [prefilled, setPrefilled] = useState(false);
  useAssistantPrefill((params) => {
    if (params.get("mode") !== "identity") return;
    setUsername(params.get("username") ?? "");
    setEmail(params.get("email") ?? "");
    setPhone(params.get("phone") ?? "");
    setPrefilled(true);
  });
  const [includeAi, setIncludeAi] = useState(true);
  const [includeSocialProviders, setIncludeSocialProviders] = useState(true);
  const [includeRegistrations, setIncludeRegistrations] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IdentityReport | null>(null);
  const [expandingId, setExpandingId] = useState<string | null>(null);
  const [expandError, setExpandError] = useState<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);

  const { loadingDeepLink, deepLinkError } = useDeepLinkedScan((job) => {
    const savedReport = job.result?.identityReport as IdentityReport | undefined;
    if (!savedReport) return;
    setError(null);
    setResult(savedReport);
    setUsername(savedReport.kind === "username" ? savedReport.target : "");
    setEmail(savedReport.kind === "email" ? savedReport.target : "");
    setPhone(savedReport.kind === "phone" ? savedReport.target : "");
    setDeepLinkNotice(`Menampilkan riwayat OSINT Identitas untuk ${savedReport.target}.`);
  });

  useEffect(() => {
    const jobId = new URLSearchParams(window.location.search).get("assistantJob");
    if (!jobId || !/^job_[A-Za-z0-9_-]{6,40}$/.test(jobId)) return;
    let cancelled = false;
    void fetch(`/api/assistant/jobs/${encodeURIComponent(jobId)}?full=1`, { cache: "no-store" })
      .then(
        (r) =>
          r.json() as Promise<{
            status?: string;
            data?: { report?: IdentityReport };
            error?: string;
          }>,
      )
      .then((body) => {
        if (cancelled) return;
        if (body.status === "done" && body.data?.report) {
          setResult(body.data.report);
          setUsername(body.data.report.kind === "username" ? body.data.report.target : "");
        } else {
          setError(body.error ?? "Hasil dari asisten suara belum tersedia.");
        }
      })
      .catch(() => {
        if (!cancelled) setError("Hasil dari asisten suara tidak dapat dimuat.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const failure = (err: unknown) =>
    err instanceof Error && err.name !== "TimeoutError"
      ? err.message
      : "Waktu pencarian habis. Periksa koneksi server lalu coba kembali.";
  const hasInput = !!(username.trim() || email.trim() || phone.trim());

  async function lookup(payload: {
    target: string;
    kind: string;
    includeAi: boolean;
    email?: string;
    phone?: string;
  }): Promise<IdentityReport> {
    const response = await fetch("/api/modules/osint/identity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, includeSocialProviders, includeRegistrations }),
      signal: AbortSignal.timeout(300000),
    });
    const body = (await response.json()) as {
      data?: IdentityReport;
      error?: { message?: string };
    };
    if (!response.ok || !body.data) {
      throw new Error(body.error?.message ?? "Pencarian tidak berhasil.");
    }
    return body.data;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setExpandError(null);
    setDeepLinkNotice(null);
    setResult(null);
    const u = username.trim().replace(/^@/, "");
    const e = email.trim();
    const p = phone.trim();
    const payload = u
      ? { target: u, kind: "username", email: e || undefined, phone: p || undefined }
      : e
        ? { target: e, kind: "email", phone: p || undefined }
        : { target: p, kind: "phone" };
    try {
      setResult(await lookup({ ...payload, includeAi }));
    } catch (err) {
      setError(failure(err));
    } finally {
      setLoading(false);
    }
  }

  async function expand(node: IdentityNode) {
    setExpandingId(node.id);
    setExpandError(null);
    try {
      const addition = await lookup({
        target: node.label,
        kind: expansionKind(node),
        includeAi: false,
      });
      setResult((current) => (current ? mergeExpansion(current, addition, node.id) : current));
    } catch (err) {
      setExpandError(`Perluasan dari ${node.label} gagal: ${failure(err)}`);
    } finally {
      setExpandingId(null);
    }
  }

  const stage = deriveIdentityStageState(loading, result);
  const stageCaption = result
    ? `Target: ${result.target} (${result.nodes.length} node, ${result.edges.length} relasi)`
    : username.trim() || email.trim() || phone.trim()
      ? `Siap menelusuri: ${username.trim() || email.trim() || phone.trim()}`
      : "Masukkan username, email, atau nomor telepon";

  return (
    <div className="space-y-6">
      <PrefillNotice show={prefilled} />
      <DeepLinkScanNotice
        loading={loadingDeepLink}
        error={deepLinkError}
        notice={deepLinkNotice}
      />

      {/* Editorial Module Header */}
      <header className="module-enter flex flex-col gap-3 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
            Modul 01 // OSINT Identitas &amp; Graf Keterkaitan
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            OSINT Akun, Email, dan Nomor Telepon
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-stone">
            Telusuri profil publik lintas platform, cek jejak registrasi, deteksi sinyal bot,
            dan tinjau keterkaitannya dalam satu graf bukti yang transparan.
          </p>
        </div>

        <Link
          href="/dashboard/riwayat"
          className="btn-editorial-secondary inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-3.5 text-xs font-semibold transition"
        >
          <span>Riwayat Scan</span>
          <span aria-hidden="true">&rarr;</span>
        </Link>
      </header>

      {/* 12-Column Asymmetric Hero: Form (7 cols) + Live 3D Constellation Stage (5 cols) */}
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <form
          onSubmit={submit}
          className="module-enter-delay-1 flex flex-col justify-between space-y-5 rounded-lg border border-hairline bg-surface p-5 sm:p-6 lg:col-span-7"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-ink">Parameter Penelusuran</h2>
              <span className="font-mono-data rounded-md border border-hairline bg-tag px-2.5 py-0.5 text-[11px] font-semibold text-ink">
                Isi minimal 1 kolom
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1.5 text-xs font-semibold text-ink">
                <span>Username</span>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  maxLength={100}
                  disabled={loading}
                  autoComplete="off"
                  className={`${control} font-mono-data block w-full`}
                  placeholder="contoh: johndoe"
                />
              </label>
              <label className="space-y-1.5 text-xs font-semibold text-ink">
                <span>Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={254}
                  disabled={loading}
                  autoComplete="off"
                  inputMode="email"
                  className={`${control} font-mono-data block w-full`}
                  placeholder="nama@domain.com"
                />
              </label>
              <label className="space-y-1.5 text-xs font-semibold text-ink">
                <span>Nomor telepon</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={32}
                  disabled={loading}
                  autoComplete="off"
                  inputMode="tel"
                  className={`${control} font-mono-data block w-full`}
                  placeholder="+6281234567890"
                />
              </label>
            </div>
            <p className="text-xs text-stone">
              Nomor tanpa kode negara otomatis dianggap nomor Indonesia (+62). Kolom tambahan
              akan digabungkan dalam graf yang sama.
            </p>

            <div className="space-y-2 rounded-md border border-hairline bg-canvas p-3.5">
              <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={includeSocialProviders}
                  onChange={(e) => setIncludeSocialProviders(e.target.checked)}
                  disabled={loading}
                  className="mt-1 h-4 w-4 accent-[var(--accent-primary)]"
                />
                <span>
                  <span className="font-medium">
                    Google Maps (Apify) dan pemeriksaan Instagram &amp; X
                  </span>
                  <span className="mt-0.5 block text-xs text-[var(--status-warn-text)]">
                    Nomor atau domain yang memenuhi syarat dapat dikirim ke Apify untuk listing
                    bisnis (dapat memakai kredit).
                  </span>
                </span>
              </label>

              <label className="flex min-h-11 cursor-pointer items-start gap-3 border-t border-hairline pt-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={includeRegistrations}
                  onChange={(e) => setIncludeRegistrations(e.target.checked)}
                  disabled={loading}
                  className="mt-1 h-4 w-4 accent-[var(--accent-primary)]"
                />
                <span>
                  <span className="font-medium">Cek registrasi dan jejak akun</span>
                  <span className="mt-0.5 block text-xs text-stone">
                    Email atau nomor dikirim ke platform yang diperiksa. Cek registrasi tidak
                    menunjukkan pemilik akun.
                  </span>
                </span>
              </label>

              <label className="flex min-h-11 cursor-pointer items-start gap-3 border-t border-hairline pt-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={includeAi}
                  onChange={(e) => setIncludeAi(e.target.checked)}
                  disabled={loading}
                  className="mt-1 h-4 w-4 accent-[var(--accent-primary)]"
                />
                <span>
                  <span className="font-medium">Tambahkan penjelasan AI</span>
                  <span className="mt-0.5 block text-xs text-stone">
                    Bukti publik diringkas oleh layanan AI yang dikonfigurasi.
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              data-assistant-action="run"
              data-assistant-label="Jalankan OSINT akun media sosial, email, nomor telepon"
              disabled={loading || !hasInput}
              className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-md px-5 py-2 text-xs font-bold tracking-[0.12em] uppercase transition disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? <ButtonSpinner /> : null}
              <span>{loading ? "Menganalisis Sumber Publik..." : "Cari Bukti Identitas"}</span>
            </button>
            <span className="font-mono-data text-[11px] text-stone">
              Tercatat otomatis di Riwayat Scan
            </span>
          </div>
        </form>

        <div className="lg:col-span-5">
          <ModuleVisualStage
            variant="identity"
            state={stage.state}
            statusLabel={stage.label}
            caption={stageCaption}
            metricLabel={stage.metric}
          />
        </div>
      </div>

      {loading ? (
        <div
          role="status"
          className="module-scan-bar rounded-lg border border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] p-4 text-sm text-[var(--accent-tint-text)]"
        >
          <p className="font-semibold">
            Menelusuri akun, memeriksa profil, dan menghitung skor dari metrik yang tersedia
            {includeAi ? ", disertai penjelasan AI" : ""}.
          </p>
          <p className="mt-1.5 text-xs text-stone">
            Proses dapat berlangsung hingga 5 menit. Hasil parsial dan keterbatasan sumber akan
            ditampilkan setelah selesai.
          </p>
        </div>
      ) : null}

      {error ? <ErrorStatePanel title="Pencarian identitas gagal" message={error} /> : null}

      {result ? (
        <div data-assistant-result className="module-enter space-y-5">
          <ProfilePanel report={result} />
          {expandError ? <ErrorStatePanel title="Perluasan gagal" message={expandError} /> : null}
          <IdentityGraph
            key={result.checkedAt}
            report={result}
            onExpand={expand}
            expandingId={expandingId}
            expandedIds={new Set(result.expansions?.map((x) => x.nodeId))}
          />

          {result.combined?.inputs.length ? (
            <ResultDetails
              title={`Input gabungan · ${result.combined.corroborated.length}/${result.combined.inputs.length} didukung sumber`}
            >
              <p className="text-xs text-stone">
                Username, domain, atau platform yang sama tidak membuktikan pemilik yang sama.
              </p>
              <ul className="space-y-2 text-sm text-ink">
                {result.combined.inputs.map((input) => (
                  <li key={input.nodeId} className="break-words">
                    {input.value} ·{" "}
                    {result.combined?.corroborated.includes(input.nodeId) ? (
                      <span className="font-semibold text-[var(--status-safe-text)]">
                        terhubung melalui bukti publik
                      </span>
                    ) : (
                      <span className="font-semibold text-[var(--status-warn-text)]">
                        belum terhubung melalui bukti publik
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </ResultDetails>
          ) : null}

          {result.maps || result.nodes.some((node) => node.kind === "place") ? (
            <ResultDetails
              title={`Lokasi bisnis · Google Maps (${result.nodes.filter((node) => node.kind === "place").length})`}
            >
              <MapsPanel report={result} />
            </ResultDetails>
          ) : null}

          {result.trust || result.ai ? (
            <ResultDetails title="Rincian penilaian">
              {result.trust ? <TrustPanel trust={result.trust} report={result} /> : null}
              {result.ai ? <IdentityAiPanel ai={result.ai} nodes={result.nodes} /> : null}
            </ResultDetails>
          ) : null}

          {result.userScanner?.runs.length ||
          result.nodes.some((node) => node.kind === "platform") ? (
            <ResultDetails title="Jejak akun dan registrasi">
              <RegistrationMatrix report={result} />
              <UserScannerPanel report={result} />
            </ResultDetails>
          ) : null}

          <ResultDetails title={`Sumber dan cakupan (${result.sources.length} sumber)`}>
            <time dateTime={result.checkedAt} className="font-mono-data text-xs text-stone">
              Diperiksa {new Date(result.checkedAt).toLocaleString("id-ID")}
            </time>
            <ul className="grid gap-2 sm:grid-cols-2">
              {result.sources.map((source) => (
                <li
                  key={source.name}
                  className="rounded-md border border-hairline bg-canvas p-3"
                >
                  <p className="text-sm font-semibold text-ink">
                    {source.name}{" "}
                    <span
                      className={
                        source.status === "ok"
                          ? "text-[var(--status-safe-text)]"
                          : "text-[var(--status-warn-text)]"
                      }
                    >
                      ·{" "}
                      {
                        {
                          ok: "Berhasil",
                          empty: "Tidak ada hasil",
                          limited: "Terbatas",
                          unavailable: "Tidak tersedia",
                          blocked: "Diblokir",
                        }[source.status]
                      }
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-stone">{source.message}</p>
                </li>
              ))}
            </ul>
            {result.notices.length ? (
              <ul className="space-y-1 text-xs text-[var(--status-warn-text)]">
                {result.notices.map((notice) => (
                  <li key={notice}>{notice}</li>
                ))}
              </ul>
            ) : null}
            {result.pivot &&
            (result.pivot.emails || result.pivot.phones || result.pivot.usernames) ? (
              <p className="text-xs text-stone">
                Perluasan otomatis: {result.pivot.emails} email, {result.pivot.phones} nomor,{" "}
                {result.pivot.usernames ?? 0} username tambahan; hingga{" "}
                {result.pivot.depth ?? 1} tingkat
                {result.pivot.skipped
                  ? ` · ${result.pivot.skipped} kontak belum ditelusuri`
                  : ""}
                .
              </p>
            ) : null}
            {result.expansions?.length ? (
              <div className="text-xs text-ink">
                <p className="font-semibold">Perluasan manual</p>
                <ul className="mt-1 space-y-1 text-stone">
                  {result.expansions.map((item) => (
                    <li key={`${item.nodeId}-${item.checkedAt}`}>
                      {item.target} · +{item.addedNodes} node
                    </li>
                  ))}
                </ul>
                {result.ai ? (
                  <p className="mt-1 text-stone">
                    Penjelasan AI hanya mencakup pencarian awal.
                  </p>
                ) : null}
              </div>
            ) : null}
            {result.aggregation ? (
              <p className="text-xs text-stone">
                Maigret + Sherlock: {result.aggregation.inputProfiles} temuan awal &rarr;{" "}
                {result.aggregation.uniqueProfiles} akun unik (sebelum penyaringan).
              </p>
            ) : null}
            {result.filtering ? (
              <p className="text-xs text-stone">
                {result.filtering.removedProfiles} halaman kosong/tidak ditemukan dihapus;{" "}
                {result.filtering.unverifiedProfiles} profil belum terverifikasi.
              </p>
            ) : null}
            {!result.nodes.some((node) => node.kind === "profile") ? (
              <p className="text-xs text-stone">
                Tidak ada profil publik yang ditemukan. Ini tidak membuktikan akun tersebut
                tidak ada.
              </p>
            ) : null}
            {result.searches.length ? (
              <div>
                <h3 className="text-sm font-semibold text-ink">Penelusuran manual</h3>
                <p className="mt-1 text-xs text-stone">
                  Tautan ini belum diperiksa dan bukan bukti.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {result.searches.map((search) => (
                    <a
                      key={search.url}
                      href={search.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${control} inline-flex items-center hover:border-terracotta`}
                    >
                      {search.label} ↗
                    </a>
                  ))}
                </div>
              </div>
            ) : null}
          </ResultDetails>
        </div>
      ) : null}
    </div>
  );
}

/** Platform × (email, nomor, akun ditemukan): shows which contact is registered where and which found account sits on the same platform. */
export function RegistrationMatrix({ report }: { report: IdentityReport }) {
  const platforms = report.nodes.filter((n) => n.kind === "platform");
  if (!platforms.length) return null;
  const label = (id: string) => report.nodes.find((n) => n.id === id);
  return (
    <section
      className="rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)]/40 p-4"
      aria-label="Platform tempat email dan nomor terdaftar"
    >
      <h3 className="font-semibold text-[var(--status-warn-text)]">
        Platform terdaftar ({platforms.length})
      </h3>
      <p className="mt-1 text-xs text-stone">
        Sumber hanya menyatakan email/nomor sudah terdaftar, tanpa URL akun. Akun hasil
        pencarian pada platform yang sama adalah petunjuk, bukan bukti akun yang sama.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-xs">
          <thead className="text-stone">
            <tr>
              <th className="py-2 pr-3 font-medium">Platform</th>
              <th className="py-2 pr-3 font-medium">Email terdaftar</th>
              <th className="py-2 pr-3 font-medium">Nomor terdaftar</th>
              <th className="py-2 font-medium">Akun ditemukan di platform ini</th>
            </tr>
          </thead>
          <tbody>
            {platforms.map((p) => {
              const into = report.edges
                .filter((e) => e.to === p.id)
                .map((e) => label(e.from))
                .filter((n): n is IdentityNode => !!n);
              const contact = (kind: "email" | "phone") =>
                into
                  .filter((n) =>
                    kind === "email"
                      ? n.kind === "email" || (n.kind === "target" && report.kind === "email")
                      : n.kind === "phone_info" ||
                        (n.kind === "target" && report.kind === "phone"),
                  )
                  .map((n) => n.label)
                  .join(", ") || "-";
              const accounts = into.filter((n) => n.kind === "profile");
              return (
                <tr key={p.id} className="border-t border-hairline text-ink">
                  <td className="py-2 pr-3 font-semibold text-terracotta">{p.label}</td>
                  <td className="py-2 pr-3 break-all">{contact("email")}</td>
                  <td className="py-2 pr-3">{contact("phone")}</td>
                  <td className="py-2">
                    {accounts.length
                      ? accounts.map((a) => (
                          <a
                            key={a.id}
                            href={a.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mr-2 text-terracotta underline underline-offset-2"
                          >
                            {a.url
                              ? new URL(a.url).pathname.replace(/^\/|\/$/g, "") || a.label
                              : a.label}
                          </a>
                        ))
                      : "-"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const CONFIDENCE_BADGE: Record<string, { text: string; className: string }> = {
  confirmed: {
    text: "Terkonfirmasi",
    className:
      "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] text-[var(--status-safe-text)]",
  },
  likely: {
    text: "Kemungkinan",
    className:
      "border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] text-[var(--accent-tint-text)]",
  },
  candidate: {
    text: "Kandidat",
    className: "border-hairline bg-tag text-stone",
  },
  conflicting: {
    text: "Bertentangan",
    className:
      "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
  },
};

/** user-scanner footprint: runs, accounts with cross-platform rating and the emails/phones taken from their metadata. */
export function UserScannerPanel({ report }: { report: IdentityReport }) {
  const runs = report.userScanner?.runs ?? [];
  if (!runs.length) return null;
  const accounts = report.nodes.filter((n) => n.kind === "profile" && n.userScanner);
  const order = ["confirmed", "likely", "candidate", "conflicting"];
  accounts.sort(
    (a, b) =>
      order.indexOf(a.userScanner!.confidence ?? "candidate") -
      order.indexOf(b.userScanner!.confidence ?? "candidate"),
  );
  const contacts = accounts.flatMap((a) =>
    (a.publishedContacts ?? [])
      .filter((c) => c.field.includes("user-scanner"))
      .map((c) => ({ ...c, account: a.label })),
  );
  return (
    <section
      className="rounded-lg border border-hairline bg-canvas p-4"
      aria-label="Jejak akun user-scanner"
    >
      <h3 className="font-semibold text-ink">Jejak akun · user-scanner</h3>
      <ul className="mt-2 space-y-1 text-xs text-stone">
        {runs.map((r) => (
          <li key={`${r.kind}-${r.target}`}>
            {r.kind === "email" ? "@" : "#"} {r.target}:{" "}
            {r.status === "ok"
              ? `${r.found} akun · ${r.kind === "email" ? `terdaftar di ${r.registered} platform · ` : ""}${r.emails} email & ${r.phones} nomor dari metadata · ${r.checked} modul (${r.errors} gagal/diblokir)`
              : r.status === "missing"
                ? "belum terpasang"
                : "gagal / batas waktu"}
          </li>
        ))}
      </ul>
      {report.userScanner!.skipped ? (
        <p className="mt-1 text-xs text-stone">
          {report.userScanner!.skipped} email/username lain tidak dipindai karena batas per
          pencarian.
        </p>
      ) : null}
      {contacts.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold text-ink">
            Email &amp; nomor yang dipublikasikan profil
          </p>
          <ul className="mt-1 space-y-1 text-xs text-ink">
            {contacts.map((c) => (
              <li key={`${c.kind}-${c.value}-${c.account}`}>
                {c.kind === "email" ? "@" : "☎"} <span className="break-all">{c.value}</span>{" "}
                <span className="text-stone">({c.account})</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {accounts.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead className="text-stone">
              <tr>
                <th className="py-2 pr-3 font-medium">Akun</th>
                <th className="py-2 pr-3 font-medium">Keterkaitan</th>
                <th className="py-2 font-medium">Metadata</th>
              </tr>
            </thead>
            <tbody>
              {accounts.slice(0, 40).map((a) => {
                const info = a.userScanner!;
                const badge = CONFIDENCE_BADGE[info.confidence ?? "candidate"]!;
                return (
                  <tr key={a.id} className="border-t border-hairline align-top text-ink">
                    <td className="py-2 pr-3">
                      <a
                        href={a.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-terracotta underline underline-offset-2"
                      >
                        {info.site}
                      </a>{" "}
                      <span className="text-stone">{info.username}</span>
                    </td>
                    <td className="py-2 pr-3">
                      <span className={`rounded-md border px-2 py-0.5 ${badge.className}`}>
                        {info.confidence ? badge.text : "Handle sama"}
                      </span>
                      {info.pivotSource ? (
                        <span className="mt-1 block text-stone">{info.pivotSource}</span>
                      ) : null}
                    </td>
                    <td className="py-2 text-stone">
                      {Object.entries(info.metadata)
                        .filter(([k]) => !["bio", "links", "verified_accounts"].includes(k))
                        .slice(0, 5)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(" · ") || "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="mt-3 text-xs text-stone">
        Terkonfirmasi = profil target sendiri menautkan akun (tautan terverifikasi
        platform/handle). Bertentangan = metadata berbeda dari akun terkonfirmasi. Dipakai pada
        skor indikasi akun valid (faktor lintas platform &amp; jejak registrasi).
      </p>
    </section>
  );
}
