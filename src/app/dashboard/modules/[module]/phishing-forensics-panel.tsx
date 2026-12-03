"use client";

import { useState } from "react";
import type {
  OsintPhishingResult,
  PhishingScoreFactor,
} from "@/features/osint-phishing/types";
import type { OsintExternalIntel } from "@/lib/tools/threat-intel-enrichment";

const CATEGORY_LABELS: Record<
  PhishingScoreFactor["category"],
  { label: string; tone: string }
> = {
  sender: {
    label: "PENGIRIM",
    tone: "border-sky-500/25 bg-sky-950/35 text-sky-200",
  },
  header: {
    label: "HEADER AUTH",
    tone: "border-sky-500/25 bg-sky-950/35 text-sky-200",
  },
  content: {
    label: "KONTEN",
    tone: "border-sky-500/25 bg-sky-950/35 text-sky-200",
  },
  domain: {
    label: "DOMAIN",
    tone: "border-sky-500/25 bg-sky-950/35 text-sky-200",
  },
  url: {
    label: "URL",
    tone: "border-sky-500/25 bg-sky-950/35 text-sky-200",
  },
  threat_intel: {
    label: "THREAT INTEL",
    tone: "border-rose-500/45 bg-rose-950/60 text-rose-200",
  },
};

export function PhishingForensicsPanel({
  analysis,
  externalIntel,
  hasSubjectOrBody,
  hasAuthHeaders,
}: {
  analysis: OsintPhishingResult;
  externalIntel?: OsintExternalIntel | null;
  hasSubjectOrBody: boolean;
  hasAuthHeaders: boolean;
}) {
  const [ruleTab, setRuleTab] = useState<"gateway" | "kql">("gateway");
  const [copiedIocs, setCopiedIocs] = useState(false);
  const [copiedRule, setCopiedRule] = useState(false);

  const scoreBreakdown = analysis.scoreBreakdown ?? [];
  const mitreTechniques = analysis.mitreTechniques ?? [];
  const defangedIocs = analysis.defangedIocs ?? [];
  const defenseRules = analysis.defenseRules;

  const hasExternalIntelActive = Boolean(
    externalIntel &&
      ((externalIntel.virusTotal.queried && !externalIntel.virusTotal.error) ||
        (externalIntel.urlhaus.queried && !externalIntel.urlhaus.error)),
  );

  const evidenceChecklist = [
    {
      label: "Identitas Pengirim / Target",
      done: Boolean(analysis.emailAssessment?.fromAddress || analysis.normalizedDomain),
      hint: analysis.emailAssessment?.fromAddress
        ? "Diperiksa"
        : "Domain/URL diperiksa",
    },
    {
      label: "Header SPF / DKIM / DMARC",
      done: hasAuthHeaders,
      hint: hasAuthHeaders ? "Diverifikasi" : "Tempel .eml / isi SPF-DMARC",
    },
    {
      label: "Subjek & Isi Pesan",
      done: hasSubjectOrBody,
      hint: hasSubjectOrBody ? "Dipindai" : "Opsional: tempel isi email",
    },
    {
      label: "Reputasi VirusTotal / URLhaus",
      done: hasExternalIntelActive,
      hint: hasExternalIntelActive ? "Aktif" : "Isi API Key di .env.local",
    },
  ];

  async function handleCopyIocs() {
    if (defangedIocs.length === 0) return;
    try {
      await navigator.clipboard.writeText(defangedIocs.join("\n"));
      setCopiedIocs(true);
      window.setTimeout(() => setCopiedIocs(false), 1800);
    } catch {
      // Ignore clipboard failure in restricted contexts.
    }
  }

  async function handleCopyRule() {
    if (!defenseRules) return;
    const text =
      ruleTab === "gateway" ? defenseRules.emailGatewayRule : defenseRules.siemKqlQuery;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRule(true);
      window.setTimeout(() => setCopiedRule(false), 1800);
    } catch {
      // Ignore clipboard failure in restricted contexts.
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Evidence Completeness Checklist + Risk Score Breakdown */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5 lg:col-span-5">
          <p className="font-mono-data text-xs font-bold tracking-wider text-sky-300 uppercase">
            Cakupan Bukti Pemeriksaan
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Menunjukkan lapisan bukti yang sudah diperiksa pada analisis ini.
          </p>

          <ul className="mt-3 space-y-2">
            {evidenceChecklist.map((item) => (
              <li
                key={item.label}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#060b16] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      item.done ? "bg-emerald-400" : "bg-amber-400"
                    }`}
                  />
                  <span className="truncate font-semibold text-slate-200">{item.label}</span>
                </div>
                <span
                  className={`font-mono-data shrink-0 text-[10px] font-semibold ${
                    item.done ? "text-emerald-300" : "text-amber-300"
                  }`}
                >
                  {item.hint}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono-data text-xs font-bold tracking-wider text-sky-300 uppercase">
              Rincian Bobot Skor Risiko ({analysis.riskScore}/100)
            </p>
            <span className="font-mono-data text-[11px] text-slate-400">
              {scoreBreakdown.length} faktor terpicu
            </span>
          </div>

          {scoreBreakdown.length === 0 ? (
            <p className="mt-3 rounded-lg border border-slate-800 bg-[#060b16] p-3 text-xs text-slate-400">
              Tidak ada faktor penambah skor risiko pada data yang dimasukkan.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {scoreBreakdown.map((factor, idx) => {
                const cat = CATEGORY_LABELS[factor.category];
                return (
                  <div
                    key={`${factor.category}-${idx}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#060b16] px-3 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span
                        className={`font-mono-data shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${cat.tone}`}
                      >
                        {cat.label}
                      </span>
                      <span className="text-slate-200">{factor.label}</span>
                    </div>
                    <span className="tabular-nums font-mono-data shrink-0 rounded bg-rose-950/70 px-2 py-0.5 text-xs font-extrabold text-rose-300">
                      +{factor.points}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 2. MITRE ATT&CK Phising Mapping */}
      {mitreTechniques.length > 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono-data text-xs font-bold tracking-wider text-sky-300 uppercase">
              Pemetaan MITRE ATT&amp;CK Phising ({mitreTechniques.length} Teknik)
            </p>
            <span className="font-mono-data text-[11px] text-slate-400">
              Referensi Taktik Blue Team
            </span>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {mitreTechniques.map((tech) => (
              <a
                key={tech.techniqueId}
                href={tech.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col justify-between rounded-lg border border-slate-800 bg-[#060b16] p-3.5 transition hover:border-sky-400/50 focus-visible:outline-2 focus-visible:outline-sky-300/80"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-data rounded border border-sky-500/30 bg-sky-950/45 px-2 py-0.5 text-[11px] font-bold text-sky-200">
                      {tech.techniqueId}
                    </span>
                    <span className="font-mono-data text-[10px] font-semibold text-slate-400 uppercase">
                      {tech.tactic}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-bold text-white transition group-hover:text-sky-200">
                    {tech.name}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{tech.reason}</p>
                </div>
                <p className="font-mono-data mt-2 text-[10px] font-semibold text-sky-300 group-hover:text-sky-200">
                  Buka dokumentasi attack.mitre.org &rarr;
                </p>
              </a>
            ))}
          </div>
        </div>
      ) : null}

      {/* 3. Defanged IOCs + Auto-Generated Email Block Rule & SIEM KQL Query */}
      <div className="grid gap-4 lg:grid-cols-12">
        {defangedIocs.length > 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono-data text-xs font-bold tracking-wider text-sky-300 uppercase">
                IOC Defanged (Aman Dibagikan)
              </p>
              <button
                type="button"
                onClick={() => void handleCopyIocs()}
                className="font-mono-data inline-flex min-h-9 items-center rounded-md border border-slate-700 bg-[#060b16] px-2.5 text-[11px] font-semibold text-sky-300 transition hover:border-sky-400/60 hover:text-white"
              >
                {copiedIocs ? "Tersalin!" : "Salin IOC"}
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Format aman untuk laporan insiden dan tiket SOC tanpa risiko terklik tidak sengaja.
            </p>
            <ul className="mt-3 space-y-1.5">
              {defangedIocs.map((ioc) => (
                <li
                  key={ioc}
                  className="font-mono-data break-words rounded-md border border-slate-800 bg-[#060b16] px-3 py-2 text-xs text-amber-200"
                >
                  {ioc}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {defenseRules ? (
          <div
            className={`rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5 ${
              defangedIocs.length > 0 ? "lg:col-span-7" : "lg:col-span-12"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono-data text-xs font-bold tracking-wider text-sky-300 uppercase">
                Aturan Blokir Gateway &amp; SIEM Hunting
              </p>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-800 bg-[#060b16] p-0.5">
                  <button
                    type="button"
                    onClick={() => setRuleTab("gateway")}
                    className={`min-h-8 rounded-md px-2.5 text-[11px] font-bold transition ${
                      ruleTab === "gateway"
                        ? "bg-slate-200 text-slate-950"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    Email Gateway
                  </button>
                  <button
                    type="button"
                    onClick={() => setRuleTab("kql")}
                    className={`min-h-8 rounded-md px-2.5 text-[11px] font-bold transition ${
                      ruleTab === "kql"
                        ? "bg-slate-200 text-slate-950"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    SIEM / KQL
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyRule()}
                  className="font-mono-data inline-flex min-h-9 items-center rounded-md border border-slate-700 bg-[#060b16] px-2.5 text-[11px] font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
                >
                  {copiedRule ? "Tersalin!" : "Salin Aturan"}
                </button>
              </div>
            </div>

            <pre className="font-mono-data mt-3 overflow-x-auto rounded-lg border border-slate-800 bg-[#060b16] p-3.5 text-[11px] leading-relaxed text-slate-200">
              {ruleTab === "gateway"
                ? defenseRules.emailGatewayRule
                : defenseRules.siemKqlQuery}
            </pre>
          </div>
        ) : null}
      </div>
    </div>
  );
}
