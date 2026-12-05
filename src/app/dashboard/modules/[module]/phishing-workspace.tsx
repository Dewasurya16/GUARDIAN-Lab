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
    badgeClass: "border-rose-500/50 bg-rose-950/70 text-rose-200",
    borderClass: "border-rose-500/45",
    barClass: "bg-rose-500",
  },
  suspicious: {
    label: "MENCURIGAKAN (SUSPICIOUS)",
    badgeClass: "border-amber-500/50 bg-amber-950/70 text-amber-200",
    borderClass: "border-amber-500/45",
    barClass: "bg-amber-400",
  },
  benign: {
    label: "AMAN / RENDAH RISIKO (BENIGN)",
    badgeClass: "border-emerald-500/50 bg-emerald-950/70 text-emerald-200",
    borderClass: "border-emerald-500/40",
    barClass: "bg-emerald-400",
  },
  unknown: {
    label: "BELUM CUKUP BUKTI (UNKNOWN)",
    badgeClass: "border-slate-600 bg-slate-900 text-slate-300",
    borderClass: "border-slate-800",
    barClass: "bg-slate-500",
  },
};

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
  const [spfResult, setSpfResult] = useState<"pass" | "fail" | "softfail" | "unknown">("unknown");
  const [dkimResult, setDkimResult] = useState<"pass" | "fail" | "unknown">("unknown");
  const [dmarcResult, setDmarcResult] = useState<"pass" | "fail" | "unknown">("unknown");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PhishingApiResponse | null>(null);
  const prefilled = useAssistantPrefill(params => {
    if (params.get("url")) setSuspiciousTarget(params.get("url")!);
    if (params.get("from")) setFromAddress(params.get("from")!);
    if (params.get("replyTo")) setReplyToAddress(params.get("replyTo")!);
  });
  const [scanSeq, setScanSeq] = useState(0);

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
    setResult(null);
    setLoading(true);

    try {
      const response = await fetch("/api/modules/osint", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          target: payload.target?.trim() ?? "",
          ...(payload.rawEmail?.trim() ? { rawEmail: payload.rawEmail } : {}),
          ...(payload.subject?.trim() ? { subject: payload.subject.trim() } : {}),
          ...(payload.bodyText?.trim() ? { bodyText: payload.bodyText.trim() } : {}),
          declaredClassification: "public_ioc",
          protectedBrands: payload.brands,
          includeRdap: true,
          ...(payload.from?.trim()
            ? {
                emailHeaders: {
                  fromAddress: payload.from.trim(),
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
      spf: spfResult,
      dkim: dkimResult,
      dmarc: dmarcResult,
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
    setSpfResult("fail");
    setDkimResult("fail");
    setDmarcResult("fail");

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
    setSpfResult("unknown");
    setDkimResult("unknown");
    setDmarcResult("unknown");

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
      spfResult !== "unknown" ||
      dkimResult !== "unknown" ||
      dmarcResult !== "unknown" ||
      (inputMode === "raw" && /authentication-results:|received-spf:/i.test(rawEmailText)),
  );

  return (
    <div className="space-y-6">
      <PrefillNotice show={prefilled} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-sky-300/85 uppercase">
            Module 02 // Phising &amp; Email Spoofing Detector
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Phising &amp; Email Analyzer
            </h1>
            <span className="font-mono-data rounded-md border border-sky-500/30 bg-sky-950/40 px-2.5 py-0.5 text-xs font-semibold text-sky-200">
              {queueName}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Deteksi email phising BEC/impersonation pada webmail gratis, tautan tiruan (
            <em>typosquatting / lookalike domain</em>), manipulasi isi pesan, spoofing header
            SPF/DKIM/DMARC, hingga inspeksi berkas <code className="font-mono-data">.eml</code>{" "}
            mentah.
          </p>
          <Link
            href="/dashboard/qr-phising"
            className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-sky-300 underline underline-offset-4 hover:text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-300"
          >
            Punya kode QR mencurigakan? Buka Pemindai QR Phising
          </Link>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleDemoBecRecruitment()}
            className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-slate-700 bg-[#0b1220] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
          >
            Uji Phising BEC / HR
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleDemoSpoofingPhishing()}
            className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-slate-700 bg-[#0b1220] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-50"
          >
            Uji Spoofing Header + Link
          </button>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 shadow-xl backdrop-blur-md sm:p-6"
      >
        <div
          role="tablist"
          aria-label="Mode analisis phising email"
          className="inline-flex flex-wrap rounded-xl border border-slate-800 bg-[#060b16] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={inputMode === "quick"}
            onClick={() => {
              setInputMode("quick");
              setError(null);
            }}
            className={`min-h-11 rounded-lg px-4 py-2 text-xs font-bold transition ${
              inputMode === "quick"
                ? "bg-teal-500 text-slate-950 shadow"
                : "text-slate-300 hover:text-white"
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
            className={`min-h-11 rounded-lg px-4 py-2 text-xs font-bold transition ${
              inputMode === "raw"
                ? "bg-teal-500 text-slate-950 shadow"
                : "text-slate-300 hover:text-white"
            }`}
          >
            2. Tempel Email Mentah / Upload .eml
          </button>
        </div>

        {inputMode === "quick" ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="phish-target"
                  className="block text-sm font-semibold text-slate-200"
                >
                  Alamat Email Pengirim, URL, atau Domain Mencurigakan
                </label>
                <input
                  id="phish-target"
                  type="text"
                  value={suspiciousTarget}
                  onChange={(e) => setSuspiciousTarget(e.target.value)}
                  placeholder="mis. https://g00gle-verify-login.xyz/signin"
                  className="font-mono-data mt-1.5 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
                />
                <p className="mt-1 text-xs text-slate-400">
                  Bisa langsung tempel alamat email pengirim (mendeteksi penyamaran perusahaan/HR
                  di Gmail/Yahoo) maupun tautan/domain dari dalam email.
                </p>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="phish-subject"
                  className="block text-sm font-semibold text-slate-200"
                >
                  Subjek Email (Opsional)
                </label>
                <input
                  id="phish-subject"
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  placeholder="mis. Undangan Interview Kerja / Akun Anda Akan Diblokir"
                  className="mt-1.5 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="phish-body"
                  className="block text-sm font-semibold text-slate-200"
                >
                  Isi Pesan / Teks Email (Opsional, untuk deteksi modus &amp; tautan tersembunyi)
                </label>
                <textarea
                  id="phish-body"
                  rows={4}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  placeholder="Tempel isi email di sini agar sistem mendeteksi pola urgensi, permintaan OTP/password, biaya akomodasi/transfer palsu, atau tautan phising di dalam teks..."
                  className="mt-1.5 block w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-800/80 pt-4">
              <p className="font-mono-data text-xs font-bold text-slate-400 uppercase">
                Verifikasi Header Email Tambahan (Opsional)
              </p>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="phish-from"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Alamat Pengirim (From)
                  </label>
                  <input
                    id="phish-from"
                    type="email"
                    value={fromAddress}
                    onChange={(e) => setFromAddress(e.target.value)}
                    placeholder="mis. security@instansi.go.id"
                    className="font-mono-data mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="phish-reply"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Alamat Balasan (Reply-To)
                  </label>
                  <input
                    id="phish-reply"
                    type="email"
                    value={replyToAddress}
                    onChange={(e) => setReplyToAddress(e.target.value)}
                    placeholder="mis. alert@domain-palsu.xyz"
                    className="font-mono-data mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="phish-return"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Return-Path (Opsional)
                  </label>
                  <input
                    id="phish-return"
                    type="text"
                    value={returnPath}
                    onChange={(e) => setReturnPath(e.target.value)}
                    placeholder="mis. bounce@mailer-asing.xyz"
                    className="font-mono-data mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="phish-spf"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Hasil SPF
                  </label>
                  <select
                    id="phish-spf"
                    value={spfResult}
                    onChange={(e) =>
                      setSpfResult(e.target.value as "pass" | "fail" | "softfail" | "unknown")
                    }
                    className="mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
                  >
                    <option value="unknown">Tidak Diketahui</option>
                    <option value="pass">PASS</option>
                    <option value="softfail">SOFTFAIL</option>
                    <option value="fail">FAIL</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="phish-dkim"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Hasil DKIM
                  </label>
                  <select
                    id="phish-dkim"
                    value={dkimResult}
                    onChange={(e) =>
                      setDkimResult(e.target.value as "pass" | "fail" | "unknown")
                    }
                    className="mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
                  >
                    <option value="unknown">Tidak Diketahui</option>
                    <option value="pass">PASS</option>
                    <option value="fail">FAIL</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="phish-dmarc"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Hasil DMARC
                  </label>
                  <select
                    id="phish-dmarc"
                    value={dmarcResult}
                    onChange={(e) =>
                      setDmarcResult(e.target.value as "pass" | "fail" | "unknown")
                    }
                    className="mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
                  >
                    <option value="unknown">Tidak Diketahui</option>
                    <option value="pass">PASS</option>
                    <option value="fail">FAIL</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-700 bg-[#060b16] p-4">
              <div>
                <p className="text-sm font-bold text-white">
                  Unggah Berkas .eml atau Tempel &quot;Tampilkan Asli&quot; (Show Original)
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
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
                  className="inline-flex min-h-11 items-center rounded-lg border border-teal-400/60 bg-teal-500/15 px-4 py-2 text-xs font-bold text-teal-200 transition hover:bg-teal-500/25"
                >
                  Pilih Berkas .eml
                </button>
                {uploadedEmlName ? (
                  <span className="font-mono-data text-xs text-teal-300">{uploadedEmlName}</span>
                ) : null}
              </div>
            </div>

            <div>
              <label htmlFor="phish-raw-eml" className="block text-sm font-semibold text-slate-200">
                Isi Header &amp; Body Email Mentah (RFC 5322)
              </label>
              <textarea
                id="phish-raw-eml"
                rows={9}
                value={rawEmailText}
                onChange={(e) => setRawEmailText(e.target.value)}
                placeholder={
                  'From: "HRD PT WinGlobal Logistics" <hr.winglobal.logistics@gmail.com>\nReply-To: konfirmasi@domain-asing.xyz\nAuthentication-Results: mx.google.com; spf=fail; dkim=fail; dmarc=fail\nSubject: Undangan Wawancara Kerja\n\nSegera konfirmasi kehadiran Anda melalui https://...'
                }
                className="font-mono-data mt-1.5 block w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2.5 text-xs leading-relaxed text-white placeholder:text-slate-500"
              />
            </div>
          </div>
        )}

        <button
          type="submit" data-assistant-action="run" data-assistant-label="Jalankan analisis phishing"
          disabled={loading}
          className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-extrabold transition disabled:opacity-60"
        >
          {loading ? <ButtonSpinner /> : null}
          <span>{loading ? "Menganalisis Indikator Phising..." : "Analisis Phising & Email"}</span>
        </button>
      </form>

      {loading ? (
        <LoadingSkeletonRows
          rows={4}
          label="Memeriksa impersonation pengirim, typosquatting, header email & reputasi..."
        />
      ) : null}
      {error ? <ErrorStatePanel title="Analisis phising gagal" message={error} /> : null}

      {result && verdictStyle ? (
        <section data-assistant-result className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#0b1220]/90 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono-data font-bold text-slate-200">
                Target: {result.analysis.target}
              </span>
              {emailInfo?.isFreeWebmail ? (
                <span className="font-mono-data rounded border border-amber-500/40 bg-amber-950/60 px-2 py-0.5 text-[10px] font-bold text-amber-200 uppercase">
                  Webmail Publik ({result.analysis.etldPlusOne ?? "freemail"})
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
              >
                Unduh JSON
              </button>
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-bold text-slate-100 transition hover:border-slate-500 hover:text-white"
              >
                Unduh Laporan (.md)
              </button>
            </div>
          </div>

          {/* Persistent Verdict & Score Header */}
          <div
            className={`space-y-3 rounded-xl border bg-[#0b1220]/95 p-5 ${verdictStyle.borderClass}`}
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
