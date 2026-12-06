"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { PhishingForensicsPanel } from "@/app/dashboard/modules/[module]/phishing-forensics-panel";
import { PrefillNotice, useAssistantPrefill } from "@/features/assistant/use-prefill";
import {
  AiSummaryCard,
  OsintExternalIntelStrip,
} from "@/app/dashboard/modules/[module]/scan-result-cards";
import {
  ScanResultSectionSwitcher,
  type ScanResultSectionItem,
} from "@/components/ui/scan-result-sections";
import {
  ButtonSpinner,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import type { AiScanSummary } from "@/lib/ai/scan-summarizer";
import { EmailReportButton, pdfSource } from "@/components/reports/email-report-button";
import { DeepLinkScanNotice } from "@/components/scan-history/deep-link-banner";
import {
  ModuleVisualStage,
  type ModuleStageState,
} from "@/components/three/module-visual-stage";
import { VERDICT_LABEL } from "@/features/scan-history/labels";
import { useDeepLinkedScan } from "@/features/scan-history/use-deep-linked-scan";
import { buildPhishingOfficialPdf, downloadPhishingOfficialPdf } from "@/lib/reports/official-pdf";
import type { OsintExternalIntel } from "@/lib/tools/threat-intel-enrichment";

interface PhishingApiResponse {
  analysis: OsintPhishingResult;
  externalIntel?: OsintExternalIntel | null;
  aiSummary?: AiScanSummary | null;
}

const VERDICT_META: Record<
  OsintPhishingResult["verdict"],
  { label: string; badgeClass: string; borderClass: string; barClass: string }
> = {
  malicious: {
    label: "TERDETEKSI PHISING (MALICIOUS)",
    badgeClass:
      "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
    borderClass: "border-[var(--status-danger-border)]",
    barClass: "bg-[var(--status-danger-solid-bg)]",
  },
  suspicious: {
    label: "MENCURIGAKAN (SUSPICIOUS)",
    badgeClass:
      "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
    borderClass: "border-[var(--status-warn-border)]",
    barClass: "bg-[var(--chart-verdict-suspicious)]",
  },
  benign: {
    label: "AMAN / RENDAH RISIKO (BENIGN)",
    badgeClass:
      "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] text-[var(--status-safe-text)]",
    borderClass: "border-[var(--status-safe-border)]",
    barClass: "bg-[var(--status-safe-solid-bg)]",
  },
  unknown: {
    label: "BELUM CUKUP BUKTI (UNKNOWN)",
    badgeClass: "border-hairline bg-tag text-ink",
    borderClass: "border-hairline",
    barClass: "bg-stone",
  },
};

function derivePhishingStage(
  loading: boolean,
  result: PhishingApiResponse | null,
): { state: ModuleStageState; label?: string; metric?: string } {
  if (loading) return { state: "scanning", label: "MEMBEDAH HEADER & TAUTAN..." };
  if (!result) return { state: "idle" };
  const { verdict, riskScore } = result.analysis;
  const metric = `Skor Risiko ${riskScore}/100`;
  if (verdict === "malicious") return { state: "danger", label: "TERDETEKSI PHISING", metric };
  if (verdict === "suspicious") return { state: "warn", label: "MENCURIGAKAN", metric };
  if (verdict === "benign") return { state: "safe", label: "RENDAH RISIKO", metric };
  return { state: "idle", label: "BELUM CUKUP BUKTI", metric };
}

export function PhishingWorkspace({ queueName }: { queueName: string }) {
  const emlInputRef = useRef<HTMLInputElement | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  const [inputMode, setInputMode] = useState<"quick" | "raw">("quick");
  const [suspiciousTarget, setSuspiciousTarget] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [rawEmailText, setRawEmailText] = useState("");
  const [uploadedEmlName, setUploadedEmlName] = useState<string | null>(null);
  const [protectedBrands] = useState(
    "instansi.go.id, google.com, kemenkeu.go.id",
  );
  const [fromAddress, setFromAddress] = useState("");
  const [replyToAddress, setReplyToAddress] = useState("");
  const [returnPath, setReturnPath] = useState("");

  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PhishingApiResponse | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const resultSectionRef = useRef<HTMLElement | null>(null);
  const prefilled = useAssistantPrefill(params => {
    if (params.get("url")) setSuspiciousTarget(params.get("url")!);
    if (params.get("from")) setFromAddress(params.get("from")!);
    if (params.get("replyTo")) setReplyToAddress(params.get("replyTo")!);
  });
  const [scanSeq, setScanSeq] = useState(0);

  const { loadingDeepLink, deepLinkError } = useDeepLinkedScan((job) => {
    const snapshot = job.result?.phishingSnapshot as PhishingApiResponse | undefined;
    if (snapshot?.analysis) {
      setError(null);
      setInputMode("quick");
      if (snapshot.analysis.target) setSuspiciousTarget(snapshot.analysis.target);
      setResult(snapshot);
      setScanSeq((prev) => prev + 1);
      setDeepLinkNotice(`Menampilkan riwayat Phishing & Email untuk ${snapshot.analysis.target}.`);
      window.setTimeout(() => {
        resultSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
      return;
    }

    const target = job.summary.target;
    if (target && target !== "-" && target !== "email-analysis") {
      setInputMode("quick");
      setSuspiciousTarget(target);
    }
    setDeepLinkNotice(
      `Riwayat lama untuk ${target} (${VERDICT_LABEL[job.summary.verdict]}) telah dimuat. Jalankan analisis ulang untuk melihat laporan detail lengkap.`,
    );
  });

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  async function executePhishingCheck(payload: {
    target?: string;
    rawEmail?: string;
    subject?: string;
    bodyText?: string;
    brands: string[];
    from?: string;
    replyTo?: string;
    returnPath?: string;
    spf: "pass" | "fail" | "softfail" | "unknown";
    dkim: "pass" | "fail" | "unknown";
    dmarc: "pass" | "fail" | "unknown";
  }) {
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setError(null);
    setPdfError(null);
    setResult(null);
    setLoading(true);

    try {
      const trimmedTarget = payload.target?.trim() ?? "";
      const targetEmailMatch = !/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmedTarget)
        ? trimmedTarget.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0] ?? ""
        : "";
      const effectiveFrom = payload.from?.trim() || targetEmailMatch;
      const includeEmailHeaders = Boolean(
        payload.from?.trim() ||
          (effectiveFrom && (payload.replyTo?.trim() || payload.returnPath?.trim())),
      );

      const response = await fetch("/api/modules/osint", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          target: trimmedTarget,
          ...(payload.rawEmail?.trim() ? { rawEmail: payload.rawEmail } : {}),
          ...(payload.subject?.trim() ? { subject: payload.subject.trim() } : {}),
          ...(payload.bodyText?.trim() ? { bodyText: payload.bodyText.trim() } : {}),
          declaredClassification: "public_ioc",
          protectedBrands: payload.brands,
          includeRdap: true,
          ...(includeEmailHeaders
            ? {
                emailHeaders: {
                  fromAddress: effectiveFrom,
                  replyToAddress: payload.replyTo?.trim() || undefined,
                  returnPath: payload.returnPath?.trim() || undefined,
                  subject: payload.subject?.trim() || undefined,
                  bodyText: payload.bodyText?.trim() || undefined,
                  spfResult: payload.spf,
                  dkimResult: payload.dkim,
                  dmarcResult: payload.dmarc,
                  extractedUrls: [],
                  attachmentSha256Hashes: [],
                },
              }
            : {}),
        }),
      });

      const body = (await response.json()) as {
        data?: PhishingApiResponse;
        error?: { message?: string };
      };

      if (!response.ok || !body.data) {
        throw new Error(body.error?.message ?? "Gagal menjalankan deteksi phising.");
      }

      setResult(body.data);
      setScanSeq((prev) => prev + 1);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Terjadi gangguan jaringan.");
    } finally {
      setLoading(false);
    }
  }

  function parseProtectedBrands(): string[] {
    return protectedBrands
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  async function handleEmlFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 100 * 1024) {
      setError("Ukuran berkas .eml/.txt melebihi batas 100 KB untuk inspeksi header & isi.");
      return;
    }
    const text = await file.text();
    setUploadedEmlName(file.name);
    setRawEmailText(text);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const brands = parseProtectedBrands();

    if (inputMode === "raw") {
      if (!rawEmailText.trim()) {
        setError("Tempel email mentah (header + isi) atau unggah berkas .eml terlebih dahulu.");
        return;
      }
      await executePhishingCheck({
        rawEmail: rawEmailText,
        brands,
        spf: "unknown",
        dkim: "unknown",
        dmarc: "unknown",
      });
      return;
    }

    const hasInput = Boolean(
      suspiciousTarget.trim() ||
        fromAddress.trim() ||
        emailSubject.trim() ||
        emailBody.trim(),
    );
    if (!hasInput) {
      setError(
        "Masukkan minimal satu data: alamat email pengirim, URL/domain mencurigakan, atau subjek & isi email.",
      );
      return;
    }

    await executePhishingCheck({
      target: suspiciousTarget,
      subject: emailSubject,
      bodyText: emailBody,
      brands,
      from: fromAddress,
      replyTo: replyToAddress,
      returnPath,
      spf: "unknown",
      dkim: "unknown",
      dmarc: "unknown",
    });
  }

  async function handleDemoSpoofingPhishing() {
    const demoUrl = "https://g00gle-verify-login.xyz/signin";
    const demoFrom = "security@google.com";
    const demoReplyTo = "alert@g00gle-verify-login.xyz";
    const demoSubject = "URGENT: Akun Anda akan diblokir dalam 24 jam";
    const demoBody =
      "Segera lakukan verifikasi akun dan masukkan kata sandi Anda melalui tautan https://g00gle-verify-login.xyz/signin agar akun tidak ditangguhkan.";

    setInputMode("quick");
    setSuspiciousTarget(demoUrl);
    setEmailSubject(demoSubject);
    setEmailBody(demoBody);
    setFromAddress(demoFrom);
    setReplyToAddress(demoReplyTo);
    setReturnPath("");

    await executePhishingCheck({
      target: demoUrl,
      subject: demoSubject,
      bodyText: demoBody,
      brands: ["google.com", "instansi.go.id"],
      from: demoFrom,
      replyTo: demoReplyTo,
      spf: "fail",
      dkim: "fail",
      dmarc: "fail",
    });
  }

  async function handleDemoBecRecruitment() {
    const demoEmail = "bebas@bebas.com";
    const demoSubject = "Undangan Wawancara Kerja PT WinGlobal Logistics - Konfirmasi Segera";
    const demoBody =
      "Selamat, Anda lolos seleksi awal. Harap konfirmasi kehadiran dalam 24 jam dan lakukan pembayaran biaya akomodasi tiket pesawat melalui rekening panitia untuk proses reimburse.";

    setInputMode("quick");
    setSuspiciousTarget(demoEmail);
    setEmailSubject(demoSubject);
    setEmailBody(demoBody);
    setFromAddress(demoEmail);
    setReplyToAddress("");
    setReturnPath("");

    await executePhishingCheck({
      target: demoEmail,
      subject: demoSubject,
      bodyText: demoBody,
      brands: parseProtectedBrands(),
      from: demoEmail,
      spf: "unknown",
      dkim: "unknown",
      dmarc: "unknown",
    });
  }

  async function handleExportPdf() {
    if (!result || exportingPdf) return;
    setPdfError(null);
    setExportingPdf(true);
    try {
      await downloadPhishingOfficialPdf({
        analysis: result.analysis,
        externalIntel: result.externalIntel ?? null,
        aiSummary: result.aiSummary ?? null,
      });
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : "Gagal menyusun dokumen PDF resmi. Silakan coba lagi.",
      );
    } finally {
      setExportingPdf(false);
    }
  }

  function handleExportJson() {
    if (!result) return;
    const slug = (result.analysis.etldPlusOne ?? result.analysis.target)
      .replace(/[^a-zA-Z0-9.-]+/g, "_")
      .slice(0, 32);
    const blob = new Blob([JSON.stringify(result, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `guardians-phising-${slug || "report"}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportMarkdown() {
    if (!result) return;
    const a = result.analysis;
    const lines = [
      "# Laporan Deteksi Phising & Email GUARDIANS",
      "",
      `- **Target:** \`${a.target}\``,
      `- **Verdict:** **${a.verdict.toUpperCase()}** (Skor Risiko: ${a.riskScore}/100)`,
      ...(a.emailAssessment?.fromAddress
        ? [`- **Pengirim (From):** \`${a.emailAssessment.fromAddress}\``]
        : []),
      ...(a.emailAssessment?.replyToAddress
        ? [`- **Reply-To:** \`${a.emailAssessment.replyToAddress}\``]
        : []),
      "",
      "## Temuan Indikator Phising",
      ...(a.warnings.length > 0
        ? a.warnings.map((w) => `- ${w}`)
        : ["- Tidak ada indikator peringatan."]),
      "",
      "## Rincian Bobot Skor",
      ...((a.scoreBreakdown?.length ?? 0) > 0
        ? (a.scoreBreakdown ?? []).map((f) => `- **+${f.points}** [${f.category.toUpperCase()}] ${f.label}`)
        : ["- Tidak ada faktor risiko tambahan."]),
      "",
      "## Pemetaan MITRE ATT&CK",
      ...((a.mitreTechniques?.length ?? 0) > 0
        ? (a.mitreTechniques ?? []).map(
            (m) => `- **${m.techniqueId}** (${m.tactic}): ${m.name} (${m.url})`,
          )
        : ["- Tidak ada teknik terpetakan."]),
      "",
      "## IOC Defanged",
      ...((a.defangedIocs?.length ?? 0) > 0
        ? (a.defangedIocs ?? []).map((ioc) => `- \`${ioc}\``)
        : ["- Tidak ada IOC."]),
      "",
      ...(a.defenseRules
        ? [
            "## Aturan Blokir Email Gateway",
            "```text",
            a.defenseRules.emailGatewayRule,
            "```",
            "",
            "## SIEM / KQL Hunting Query",
            "```kql",
            a.defenseRules.siemKqlQuery,
            "```",
            "",
          ]
        : []),
      ...(result.aiSummary
        ? [
            `## Ringkasan SOC (${result.aiSummary.provider} / ${result.aiSummary.modelName})`,
            result.aiSummary.summary,
            "",
            "### Rekomendasi Aksi",
            ...result.aiSummary.recommendedActions.map((act, idx) => `${idx + 1}. ${act}`),
          ]
        : []),
    ];

    const slug = (a.etldPlusOne ?? a.target).replace(/[^a-zA-Z0-9.-]+/g, "_").slice(0, 32);
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `guardians-phising-${slug || "report"}.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const verdictStyle = result ? VERDICT_META[result.analysis.verdict] : null;
  const emailInfo = result?.analysis.emailAssessment;
  const hasSubjectOrBody = Boolean(
    emailInfo?.subject ||
      emailSubject.trim() ||
      emailBody.trim() ||
      (inputMode === "raw" && rawEmailText.trim()),
  );
  const hasAuthHeaders = Boolean(
    (emailInfo?.authFailures.length ?? 0) > 0 ||
      (inputMode === "raw" && /authentication-results:|received-spf:/i.test(rawEmailText)),
  );

  const phishingStage = derivePhishingStage(loading, result);
  const phishingStageCaption = result
    ? `Target: ${result.analysis.target}`
    : suspiciousTarget.trim()
      ? `Siap memeriksa: ${suspiciousTarget.trim()}`
      : "Siap memeriksa tautan, pengirim, atau berkas .eml";

  return (
    <div className="space-y-6">
      <PrefillNotice show={prefilled} />
      <DeepLinkScanNotice
        loading={loadingDeepLink}
        error={deepLinkError}
        notice={deepLinkNotice}
      />

      <header className="module-enter flex flex-col gap-3 border-b border-hairline pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
            Modul 02 // Phising &amp; Email Spoofing Detector
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Phising &amp; Email Analyzer
            </h1>
            <span className="font-mono-data rounded-md border border-hairline bg-tag px-2.5 py-0.5 text-xs font-semibold text-ink">
              {queueName}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-stone">
            Deteksi email phising BEC/impersonation pada webmail gratis, tautan tiruan (
            <em>typosquatting / lookalike domain</em>), manipulasi isi pesan, spoofing header
            SPF/DKIM/DMARC, hingga inspeksi berkas <code className="font-mono-data">.eml</code>{" "}
            mentah.
          </p>
          <Link
            href="/dashboard/qr-phising"
            className="mt-2 inline-flex min-h-11 items-center text-xs font-semibold text-terracotta underline underline-offset-4 transition hover:opacity-80"
          >
            Punya kode QR mencurigakan? Buka Pemindai QR Phising &rarr;
          </Link>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleDemoBecRecruitment()}
            className="btn-editorial-secondary inline-flex min-h-11 shrink-0 items-center rounded-md px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50"
          >
            Uji Phising BEC / HR
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleDemoSpoofingPhishing()}
            className="btn-editorial-secondary inline-flex min-h-11 shrink-0 items-center rounded-md px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50"
          >
            Uji Spoofing Header + Link
          </button>
          <Link
            href="/dashboard/riwayat"
            className="btn-editorial-secondary inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold transition"
          >
            <span>Riwayat Scan</span>
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
      </header>

      {/* 12-Column Asymmetric Hero: Form (7 cols) + Live 3D Phishing Shield Stage (5 cols) */}
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="module-enter-delay-1 space-y-5 rounded-lg border border-hairline bg-surface p-5 sm:p-6 lg:col-span-7"
        >
          <div
            role="tablist"
            aria-label="Mode analisis phising email"
            className="grid gap-1.5 rounded-md border border-hairline bg-canvas p-1 sm:grid-cols-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "quick"}
              onClick={() => {
                setInputMode("quick");
                setError(null);
              }}
              className={`min-h-11 rounded-md px-3.5 py-2 text-xs font-bold transition ${
                inputMode === "quick"
                  ? "bg-terracotta text-terracotta-fg"
                  : "text-ink hover:bg-tag"
              }`}
            >
              1. Cek Email, Tautan &amp; Isi Pesan
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "raw"}
              onClick={() => {
                setInputMode("raw");
                setError(null);
              }}
              className={`min-h-11 rounded-md px-3.5 py-2 text-xs font-bold transition ${
                inputMode === "raw"
                  ? "bg-terracotta text-terracotta-fg"
                  : "text-ink hover:bg-tag"
              }`}
            >
              2. Tempel Email Mentah / Upload .eml
            </button>
          </div>

          {inputMode === "quick" ? (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="phish-target"
                  className="block text-xs font-semibold text-ink"
                >
                  Alamat Email Pengirim, URL, atau Domain Mencurigakan
                </label>
                <input
                  id="phish-target"
                  type="text"
                  value={suspiciousTarget}
                  onChange={(e) => setSuspiciousTarget(e.target.value)}
                  placeholder="mis. https://g00gle-verify-login.xyz/signin"
                  className="font-mono-data mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                />
                <p className="mt-1 text-xs text-stone">
                  Bisa tempel alamat email pengirim (deteksi penyamaran HR/instansi di webmail
                  publik) maupun tautan atau domain dari dalam email.
                </p>
              </div>

              <div>
                <label
                  htmlFor="phish-subject"
                  className="block text-xs font-semibold text-ink"
                >
                  Subjek Email (Opsional)
                </label>
                <input
                  id="phish-subject"
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  placeholder="mis. Undangan Interview Kerja / Akun Anda Akan Diblokir"
                  className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="phish-body"
                  className="block text-xs font-semibold text-ink"
                >
                  Isi Pesan / Teks Email (Opsional, untuk deteksi modus &amp; tautan tersembunyi)
                </label>
                <textarea
                  id="phish-body"
                  rows={3}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  placeholder="Tempel isi email di sini agar sistem mendeteksi pola urgensi, permintaan OTP/password, biaya akomodasi/transfer palsu, atau tautan phising..."
                  className="mt-1.5 block w-full rounded-md border border-hairline bg-canvas px-3.5 py-2.5 text-sm text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                />
              </div>

              <div className="space-y-3 border-t border-hairline pt-4">
                <p className="font-mono-data text-[11px] font-bold tracking-wider text-stone uppercase">
                  Verifikasi Header Email Tambahan (Opsional)
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="phish-from"
                      className="block text-xs font-semibold text-ink"
                    >
                      Alamat Pengirim (From)
                    </label>
                    <input
                      id="phish-from"
                      type="email"
                      value={fromAddress}
                      onChange={(e) => setFromAddress(e.target.value)}
                      placeholder="mis. security@instansi.go.id"
                      className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-xs text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="phish-reply"
                      className="block text-xs font-semibold text-ink"
                    >
                      Alamat Balasan (Reply-To)
                    </label>
                    <input
                      id="phish-reply"
                      type="email"
                      value={replyToAddress}
                      onChange={(e) => setReplyToAddress(e.target.value)}
                      placeholder="mis. alert@domain-palsu.xyz"
                      className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-xs text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="phish-return"
                      className="block text-xs font-semibold text-ink"
                    >
                      Return-Path (Opsional)
                    </label>
                    <input
                      id="phish-return"
                      type="text"
                      value={returnPath}
                      onChange={(e) => setReturnPath(e.target.value)}
                      placeholder="mis. bounce@mailer-asing.xyz"
                      className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-xs text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-hairline bg-canvas p-4">
                <div>
                  <p className="text-sm font-bold text-ink">
                    Unggah Berkas .eml atau Tempel &quot;Tampilkan Asli&quot; (Show Original)
                  </p>
                  <p className="mt-0.5 text-xs text-stone">
                    Otomatis membaca From, Reply-To, Return-Path, Authentication-Results
                    (SPF/DKIM/DMARC), Subject, isi pesan, dan seluruh tautan tersembunyi.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={emlInputRef}
                    type="file"
                    accept=".eml,.txt,message/rfc822"
                    onChange={(e) => void handleEmlFileChange(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => emlInputRef.current?.click()}
                    className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-xs font-bold transition"
                  >
                    Pilih Berkas .eml
                  </button>
                  {uploadedEmlName ? (
                    <span className="font-mono-data text-xs font-semibold text-terracotta">
                      {uploadedEmlName}
                    </span>
                  ) : null}
                </div>
              </div>

              <div>
                <label htmlFor="phish-raw-eml" className="block text-xs font-semibold text-ink">
                  Isi Header &amp; Body Email Mentah (RFC 5322)
                </label>
                <textarea
                  id="phish-raw-eml"
                  rows={8}
                  value={rawEmailText}
                  onChange={(e) => setRawEmailText(e.target.value)}
                  placeholder={
                    'From: "HRD PT WinGlobal Logistics" <hr.winglobal.logistics@gmail.com>\nReply-To: konfirmasi@domain-asing.xyz\nAuthentication-Results: mx.google.com; spf=fail; dkim=fail; dmarc=fail\nSubject: Undangan Wawancara Kerja\n\nSegera konfirmasi kehadiran Anda melalui https://...'
                  }
                  className="font-mono-data mt-1.5 block w-full rounded-md border border-hairline bg-canvas px-3.5 py-2.5 text-xs leading-relaxed text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            data-assistant-action="run"
            data-assistant-label="Jalankan analisis phishing"
            disabled={loading}
            className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-md px-6 py-2.5 text-xs font-bold tracking-[0.12em] uppercase transition disabled:opacity-60"
          >
            {loading ? <ButtonSpinner /> : null}
            <span>
              {loading ? "Menganalisis Indikator Phising..." : "Analisis Phising & Email"}
            </span>
          </button>
        </form>

        <div className="lg:col-span-5">
          <ModuleVisualStage
            variant="phishing"
            state={phishingStage.state}
            statusLabel={phishingStage.label}
            caption={phishingStageCaption}
            metricLabel={phishingStage.metric}
          />
        </div>
      </div>

      {loading ? (
        <div className="module-scan-bar rounded-lg border border-hairline bg-surface p-4">
          <LoadingSkeletonRows
            rows={4}
            label="Memeriksa impersonation pengirim, typosquatting, header email & reputasi..."
          />
        </div>
      ) : null}
      {error ? <ErrorStatePanel title="Analisis phising gagal" message={error} /> : null}

      {result && verdictStyle ? (
        <section
          ref={resultSectionRef}
          data-assistant-result
          className="module-enter space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono-data font-bold text-ink">
                Target: {result.analysis.target}
              </span>
              {emailInfo?.isFreeWebmail ? (
                <span className="font-mono-data rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--status-warn-text)] uppercase">
                  Webmail Publik ({result.analysis.etldPlusOne ?? "freemail"})
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3 text-xs font-semibold transition"
              >
                Unduh JSON
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleExportPdf()}
                className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-md px-3.5 text-xs font-bold transition disabled:opacity-60"
              >
                {exportingPdf ? <ButtonSpinner /> : null}
                <span>{exportingPdf ? "Menyusun PDF..." : "Unduh PDF Resmi"}</span>
              </button>
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3 text-xs font-semibold transition"
              >
                Unduh Laporan (.md)
              </button>
              <EmailReportButton
                kind="phishing"
                label="Kirim PDF ke Email Saya"
                source={pdfSource(() =>
                  buildPhishingOfficialPdf({
                    analysis: result.analysis,
                    externalIntel: result.externalIntel ?? null,
                    aiSummary: result.aiSummary ?? null,
                  }),
                )}
                className="btn-editorial-secondary inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-xs font-semibold transition disabled:opacity-60"
              />
            </div>
          </div>

          {pdfError ? (
            <ErrorStatePanel title="Gagal mengunduh PDF resmi" message={pdfError} />
          ) : null}

          {/* Persistent Verdict & Score Header */}
          <div
            className={`space-y-3 rounded-lg border bg-surface p-5 ${verdictStyle.borderClass}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5">
                <p className="font-mono-data text-xs text-slate-400 uppercase">
                  Hasil Deteksi Phising &amp; Email
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`font-mono-data inline-flex rounded-md border px-2.5 py-1 text-xs font-extrabold tracking-wider uppercase ${verdictStyle.badgeClass}`}
                  >
                    {verdictStyle.label}
                  </span>
                  <span className="tabular-nums font-mono-data text-lg font-extrabold text-white">
                    Skor Risiko: {result.analysis.riskScore}/100
                  </span>
                </div>
              </div>
              <span className="font-mono-data rounded-md border border-slate-800 bg-[#060b16] px-2.5 py-1 text-xs text-slate-300">
                Domain: {result.analysis.etldPlusOne ?? result.analysis.normalizedDomain ?? "-"}
              </span>
            </div>

            <div
              aria-label={`Skor risiko ${result.analysis.riskScore} dari 100`}
              className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${verdictStyle.barClass}`}
                style={{ width: `${Math.max(4, result.analysis.riskScore)}%` }}
              />
            </div>
          </div>

          {(() => {
            const hasHeaderIssues = Boolean(
              emailInfo &&
                (emailInfo.freemailImpersonation ||
                  emailInfo.displayNameSpoofing ||
                  emailInfo.disposableEmailDetected ||
                  emailInfo.replyToMismatch ||
                  emailInfo.returnPathMismatch ||
                  emailInfo.authFailures.length > 0),
            );
            const intelFlagged = Boolean(
              result.externalIntel &&
                (result.externalIntel.urlhaus.found ||
                  result.externalIntel.virusTotal.malicious > 0),
            );
            const intelQueried = Boolean(
              result.externalIntel &&
                (result.externalIntel.urlhaus.queried ||
                  result.externalIntel.virusTotal.queried),
            );
            const mitreCount = (result.analysis.mitreTechniques ?? []).length;

            const phishingSections: ScanResultSectionItem[] = [
              {
                id: "ringkasan-indikator",
                tag: "ANALISIS UTAMA",
                title: "Ringkasan AI & Indikator",
                subtitle: "Ringkasan AI SOC, deteksi typosquatting, dan daftar temuan phising",
                badge:
                  result.analysis.warnings.length > 0
                    ? `${result.analysis.warnings.length} temuan`
                    : "Nol temuan",
                tone:
                  result.analysis.warnings.length > 0
                    ? result.analysis.riskScore >= 60
                      ? "danger"
                      : "warn"
                    : "safe",
                content: (
                  <div className="space-y-4">
                    {result.aiSummary ? <AiSummaryCard aiSummary={result.aiSummary} /> : null}

                    {result.analysis.typosquatting.isSuspected ? (
                      <div className="rounded-lg border border-amber-500/45 bg-amber-950/50 p-3.5 text-sm text-amber-100">
                        <strong>Indikasi Typosquatting:</strong> Domain mirip dengan{" "}
                        <code className="font-mono-data">
                          {result.analysis.typosquatting.matchedBrand}
                        </code>{" "}
                        (sinyal: {result.analysis.typosquatting.signals.join(", ")}).
                      </div>
                    ) : null}

                    {result.analysis.warnings.length > 0 ? (
                      <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 p-4 text-xs text-rose-100">
                        <p className="font-bold tracking-wider uppercase">
                          Temuan Indikator Phising ({result.analysis.warnings.length}):
                        </p>
                        <ul className="mt-2 list-disc space-y-1.5 pl-4 leading-relaxed">
                          {result.analysis.warnings.map((w) => (
                            <li key={w}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5 text-xs text-slate-300">
                        Belum ditemukan indikator phising otomatis dari input singkat ini. Untuk
                        hasil paling akurat, tempelkan <strong>Subjek + Isi Email</strong> atau
                        unggah <strong>berkas .eml / Show Original</strong> di Tab 2.
                      </div>
                    )}
                  </div>
                ),
              },
              {
                id: "identitas-auth",
                tag: "HEADER & TAUTAN",
                title: "Identitas Pengirim & Auth",
                subtitle: "From, Reply-To, SPF/DKIM/DMARC, dan tautan terekstrak dari email",
                badge: emailInfo
                  ? `${emailInfo.extractedUrlCount} tautan`
                  : "Input Domain/URL",
                tone: hasHeaderIssues ? "danger" : emailInfo ? "info" : "neutral",
                content: (
                  <div className="space-y-4">
                    {emailInfo ? (
                      <div className="grid gap-3 rounded-lg border border-slate-800 bg-[#060b16] p-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="min-w-0">
                          <p className="font-mono-data text-[10px] font-semibold text-slate-400 uppercase">
                            Pengirim (From)
                          </p>
                          <p className="font-mono-data mt-1 break-words text-xs font-semibold text-white">
                            {emailInfo.fromAddress ?? "Tidak tersedia"}
                          </p>
                          {emailInfo.displayName ? (
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              Display: {emailInfo.displayName}
                            </p>
                          ) : null}
                        </div>

                        <div className="min-w-0">
                          <p className="font-mono-data text-[10px] font-semibold text-slate-400 uppercase">
                            Reply-To / Return-Path
                          </p>
                          <p className="font-mono-data mt-1 break-words text-xs text-slate-200">
                            {emailInfo.replyToAddress ??
                              emailInfo.returnPathAddress ??
                              "Sama / Tidak diisi"}
                          </p>
                          {emailInfo.replyToMismatch || emailInfo.returnPathMismatch ? (
                            <span className="font-mono-data mt-1 inline-block rounded bg-rose-950 px-1.5 py-0.5 text-[10px] font-bold text-rose-300 uppercase">
                              Domain Tidak Cocok
                            </span>
                          ) : null}
                        </div>

                        <div className="min-w-0">
                          <p className="font-mono-data text-[10px] font-semibold text-slate-400 uppercase">
                            Sinyal Identitas &amp; Auth
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {emailInfo.freemailImpersonation ? (
                              <span className="font-mono-data rounded border border-rose-500/40 bg-rose-950/70 px-1.5 py-0.5 text-[10px] font-bold text-rose-200 uppercase">
                                BEC / Freemail
                              </span>
                            ) : null}
                            {emailInfo.displayNameSpoofing ? (
                              <span className="font-mono-data rounded border border-rose-500/40 bg-rose-950/70 px-1.5 py-0.5 text-[10px] font-bold text-rose-200 uppercase">
                                Display Spoof
                              </span>
                            ) : null}
                            {emailInfo.disposableEmailDetected ? (
                              <span className="font-mono-data rounded border border-rose-500/40 bg-rose-950/70 px-1.5 py-0.5 text-[10px] font-bold text-rose-200 uppercase">
                                Disposable Mail
                              </span>
                            ) : null}
                            {emailInfo.authFailures.map((fail) => (
                              <span
                                key={fail}
                                className="font-mono-data rounded border border-rose-500/40 bg-rose-950/70 px-1.5 py-0.5 text-[10px] font-bold text-rose-200 uppercase"
                              >
                                {fail}
                              </span>
                            ))}
                            {!emailInfo.freemailImpersonation &&
                            !emailInfo.displayNameSpoofing &&
                            !emailInfo.disposableEmailDetected &&
                            emailInfo.authFailures.length === 0 ? (
                              <span className="text-xs text-slate-400">
                                Tidak ada anomali header
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <p className="font-mono-data text-[10px] font-semibold text-slate-400 uppercase">
                            Status Domain &amp; Tautan
                          </p>
                          {emailInfo.isFreeWebmail ? (
                            <p className="mt-1 text-xs font-semibold text-amber-300">
                              Webmail Publik ({result.analysis.etldPlusOne ?? "freemail"}), bukan
                              domain korporat
                            </p>
                          ) : (
                            <p className="font-mono-data mt-1 text-xs text-slate-200">
                              {emailInfo.domainEmailAuth
                                ? `SPF: ${emailInfo.domainEmailAuth.hasSpf ? "ADA" : "TIDAK"} | DMARC: ${emailInfo.domainEmailAuth.hasDmarc ? "ADA" : "TIDAK"} | MX: ${emailInfo.domainEmailAuth.hasMx ? "ADA" : "TIDAK"}`
                                : "DNS tidak merespons / offline"}
                            </p>
                          )}
                          <p className="font-mono-data mt-0.5 text-[11px] text-slate-400">
                            Tautan terekstrak: {emailInfo.extractedUrlCount}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
                        Input ini dipindai sebagai domain atau tautan langsung tanpa header email.
                        Untuk analisis pengirim dan autentikasi SPF/DKIM/DMARC, masukkan alamat
                        pengirim atau unggah berkas .eml.
                      </div>
                    )}

                    {(emailInfo?.extractedUrls?.length ?? 0) > 0 ? (
                      <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5 text-xs">
                        <p className="font-mono-data font-bold text-slate-300 uppercase">
                          Tautan yang Ditemukan di Dalam Email ({emailInfo?.extractedUrls?.length})
                        </p>
                        <ul className="mt-1.5 space-y-1">
                          {emailInfo?.extractedUrls?.map((url) => (
                            <li key={url} className="font-mono-data break-all text-amber-300">
                              {url}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ),
              },
              {
                id: "reputasi-eksternal",
                tag: "THREAT INTEL",
                title: "Reputasi URLhaus & VT",
                subtitle: "Verifikasi reputasi domain atau URL pada basis data ancaman global",
                badge: intelFlagged
                  ? "Terdeteksi"
                  : intelQueried
                    ? "Diperiksa"
                    : "Opsional",
                tone: intelFlagged ? "danger" : intelQueried ? "safe" : "neutral",
                content: result.externalIntel ? (
                  <OsintExternalIntelStrip externalIntel={result.externalIntel} />
                ) : (
                  <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
                    Intelijen ancaman eksternal tidak dijalankan untuk target ini.
                  </div>
                ),
              },
              {
                id: "forensik-mitre",
                tag: "DFIR & ATURAN",
                title: "Forensik, MITRE & Blokir",
                subtitle: "Rincian skor, kelengkapan bukti, MITRE ATT&CK, IOC defang & rule KQL",
                badge:
                  mitreCount > 0 ? `${mitreCount} teknik MITRE` : "Aturan Siap Pakai",
                tone: mitreCount > 0 ? "warn" : "info",
                content: (
                  <PhishingForensicsPanel
                    analysis={result.analysis}
                    externalIntel={result.externalIntel}
                    hasSubjectOrBody={hasSubjectOrBody}
                    hasAuthHeaders={hasAuthHeaders}
                  />
                ),
              },
            ];

            return (
              <ScanResultSectionSwitcher
                sections={phishingSections}
                ariaLabel="Kategori hasil scan Phishing dan Email"
                resetKey={scanSeq}
              />
            );
          })()}
        </section>
      ) : null}
    </div>
  );
}
