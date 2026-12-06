import type { jsPDF } from "jspdf";
import { defangIndicator } from "@/features/web-security/formatters";
import type {
  BulkThreatBatchReport,
  FindingRiskLevel,
  ThreatIntelReport,
  ThreatReputationStatus,
  UnifiedWebSecurityScanBundle,
} from "@/features/web-security/types";
import type { WebSecurityScanReport } from "@/lib/tools/web-security";
import {
  STATUS_FAIL,
  STATUS_PASS,
  STATUS_WARN,
  colorColumn,
  compactDate,
  computeShortRefHex,
  fileSlug,
  formatDateId,
  pdfText,
  stampCleanFooters,
  startOfficialPdf,
  type OfficialPdfWriter,
} from "./pdf-kit";

type Rgb = [number, number, number];

const CHECK_STATUS: Record<"pass" | "warn" | "fail", string> = { pass: "PATUH", warn: "PERLU CEK", fail: "GAGAL" };
const SEVERITY_TEXT: Record<FindingRiskLevel, string> = { Critical: "KRITIS", High: "TINGGI", Medium: "SEDANG", Low: "RENDAH", Info: "INFO" };
const SEVERITY_COLOR: Record<string, Rgb> = { KRITIS: STATUS_FAIL, TINGGI: STATUS_FAIL, SEDANG: STATUS_WARN };
const REPUTATION_COLOR: Record<ThreatReputationStatus, Rgb> = { Aman: STATUS_PASS, Mencurigakan: STATUS_WARN, Berbahaya: STATUS_FAIL };
const reputationColor = (text: string): Rgb | null =>
  REPUTATION_COLOR[(text.charAt(0) + text.slice(1).toLowerCase()) as ThreatReputationStatus] ?? null;
const severityColor = (text: string): Rgb | null => SEVERITY_COLOR[text] ?? null;
const statusColor = (text: string): Rgb | null =>
  text === "PATUH" ? STATUS_PASS : text === "PERLU CEK" ? STATUS_WARN : text === "GAGAL" ? STATUS_FAIL : null;

const LABEL_COLUMN = { 0: { cellWidth: 52, fontStyle: "bold" }, 1: { cellWidth: "auto" } };
const yesNo = (value: boolean) => (value ? "Ya" : "Tidak");


function writeWebsiteAudit(w: OfficialPdfWriter, report: WebSecurityScanReport): void {
  const counts = report.findingCounts;
  w.heading("Ringkasan Hasil Audit");
  w.table({
    head: [["Atribut", "Nilai"]],
    body: [
      ["Target", pdfText(report.targetUrl)],
      ["URL Akhir", pdfText(report.finalUrl)],
      ["Status HTTP", report.httpStatus === null ? "Tidak terjangkau" : String(report.httpStatus)],
      ["Memakai HTTPS", yesNo(report.isHttps)],
      ["Skor Keamanan", `${report.securityScore}/100 (Nilai ${report.grade})`],
      ["Jumlah Temuan", `Kritis ${counts.Critical} | Tinggi ${counts.High} | Sedang ${counts.Medium} | Rendah ${counts.Low} | Info ${counts.Info}`],
      ["Waktu Pemeriksaan", formatDateId(report.scannedAt)],
    ],
    columnStyles: LABEL_COLUMN,
  });

  if (report.categoryScores.length > 0) {
    w.heading("Skor per Kategori");
    w.table({
      head: [["Kategori", "Skor", "Status"]],
      body: report.categoryScores.map((item) => [pdfText(item.label), `${item.score}/100`, CHECK_STATUS[item.status]]),
      columnStyles: { 0: { cellWidth: 82, fontStyle: "bold" }, 1: { halign: "center" }, 2: { halign: "center", fontStyle: "bold" } },
      didParseCell: colorColumn(2, statusColor),
    });
  }

  w.heading("Temuan & Rekomendasi Perbaikan");
  if (report.findings.length === 0) {
    w.paragraph("Tidak ada temuan pada pemeriksaan pasif ini.");
  } else {
    w.table({
      head: [["No", "Tingkat", "Temuan", "Bukti", "Saran Perbaikan"]],
      body: report.findings.map((finding, index) => {
        const refs = [finding.owaspTop10, finding.cweId, finding.owaspAsvs].filter(Boolean).join(" | ");
        return [
          String(index + 1),
          SEVERITY_TEXT[finding.severity],
          `${pdfText(finding.title)}\n${pdfText(finding.summary)}${refs ? `\nRef: ${pdfText(refs)}` : ""}`,
          pdfText(finding.evidence),
          pdfText(finding.remediation),
        ];
      }),
      columnStyles: {
        0: { cellWidth: 9, halign: "center" },
        1: { cellWidth: 17, fontStyle: "bold" },
        2: { cellWidth: 62 },
        3: { cellWidth: 42 },
        4: { cellWidth: "auto" },
      },
      didParseCell: colorColumn(1, severityColor),
    });
  }

  w.heading("Header Keamanan HTTP");
  w.table({
    head: [["Header", "Status", "Nilai Terpasang", "Rekomendasi"]],
    body: report.headers.map((header) => [
      pdfText(header.header),
      CHECK_STATUS[header.status],
      pdfText(header.value, "Tidak ada"),
      pdfText(header.qualityNote ? `${header.recommendation} ${header.qualityNote}` : header.recommendation),
    ]),
    columnStyles: { 0: { cellWidth: 44, fontStyle: "bold" }, 1: { cellWidth: 20, fontStyle: "bold" }, 2: { cellWidth: 50 }, 3: { cellWidth: "auto" } },
    didParseCell: colorColumn(1, statusColor),
  });
  if (report.informationLeakHeaders.length > 0 || report.detectedTechnologies.length > 0) {
    const leaks = report.detectedTechnologies.map((tech) => `${tech.name} (${tech.sourceHeader}: ${tech.rawValue})`);
    w.paragraph(`Header yang membocorkan teknologi: ${pdfText((leaks.length ? leaks : report.informationLeakHeaders).join(", "))}.`);
  }

  const tls = report.tls;
  w.heading("Sertifikat & Enkripsi TLS");
  w.table({
    head: [["Atribut TLS", "Nilai"]],
    body: tls.inspected
      ? [
          ["Protokol", pdfText(tls.protocol)],
          ["Cipher", pdfText(tls.cipherName)],
          ["Subjek Sertifikat", pdfText(tls.subjectCn)],
          ["Penerbit", pdfText(tls.issuer)],
          ["Berlaku Hingga", tls.validTo ? formatDateId(tls.validTo) : "-"],
          ["Sisa Masa Berlaku", tls.daysRemaining === null ? "-" : `${tls.daysRemaining} hari${tls.isExpired ? " (KEDALUWARSA)" : ""}`],
          ["Kekuatan Cipher", report.tlsCipherAudit ? `${report.tlsCipherAudit.strength.toUpperCase()}: ${pdfText(report.tlsCipherAudit.note)}` : "-"],
          ["Pengalihan HTTP ke HTTPS", pdfText(report.httpToHttpsCheck.note)],
        ]
      : [["Status", "Sertifikat TLS tidak dapat diperiksa (situs tidak memakai HTTPS atau tidak terjangkau)."]],
    columnStyles: LABEL_COLUMN,
  });

  if (report.cookieAudit.length > 0) {
    w.heading("Keamanan Cookie");
    w.table({
      head: [["Cookie", "Secure", "HttpOnly", "SameSite", "Status", "Catatan"]],
      body: report.cookieAudit.map((cookie) => [
        pdfText(cookie.name),
        yesNo(cookie.secure),
        yesNo(cookie.httpOnly),
        pdfText(cookie.sameSite, "Tidak ada"),
        CHECK_STATUS[cookie.status],
        pdfText(cookie.issues.join("; "), "-"),
      ]),
      columnStyles: { 0: { cellWidth: 30, fontStyle: "bold" }, 4: { fontStyle: "bold" }, 5: { cellWidth: 60 } },
      didParseCell: colorColumn(4, statusColor),
    });
  }

  const email = report.emailAuthPosture;
  w.heading("CORS, Postur Email Domain & CAA");
  w.table({
    head: [["Pemeriksaan", "Status", "Keterangan"]],
    body: [
      ["CORS", CHECK_STATUS[report.corsAudit.status], pdfText(report.corsAudit.note)],
      ["SPF", CHECK_STATUS[email.spf.status], pdfText(email.spf.record ? `${email.spf.note} (${email.spf.record})` : email.spf.note)],
      ["DMARC", CHECK_STATUS[email.dmarc.status], pdfText(email.dmarc.record ? `${email.dmarc.note} (${email.dmarc.record})` : email.dmarc.note)],
      ["CAA", report.caaAudit.status === "pass" ? "PATUH" : "INFO", pdfText(report.caaAudit.note)],
    ],
    columnStyles: { 0: { cellWidth: 26, fontStyle: "bold" }, 1: { cellWidth: 22, fontStyle: "bold" }, 2: { cellWidth: "auto" } },
    didParseCell: colorColumn(1, statusColor),
  });

  const owasp = report.owaspCompliance;
  if (owasp && owasp.pillars.length > 0) {
    w.heading("Kepatuhan OWASP (Cakupan Pasif)");
    w.table({
      head: [["Pilar", "Acuan", "Lulus", "Status"]],
      body: owasp.pillars.map((pillar) => [
        `${pdfText(pillar.code)} ${pdfText(pillar.title)}`,
        pdfText(pillar.standardRef),
        `${pillar.passed}/${pillar.total} (${pillar.percent}%)`,
        CHECK_STATUS[pillar.status],
      ]),
      columnStyles: { 0: { cellWidth: 62, fontStyle: "bold" }, 2: { halign: "center" }, 3: { fontStyle: "bold" } },
      didParseCell: colorColumn(3, statusColor),
    });
    w.paragraph(`Kepatuhan keseluruhan: ${owasp.overallPercent}%. ${pdfText(owasp.scopeDisclaimer)}`);
  }

  w.heading("Catatan & Batasan");
  w.paragraph(
    "Audit ini pasif: GUARDIANS hanya membaca respons publik situs (header, sertifikat, HTML, DNS) tanpa mencoba eksploitasi. Hasilnya bukan uji penetrasi dan bukan jaminan situs bebas celah.",
  );
  if (report.sourcesUsed.length > 0) w.paragraph(`Sumber yang dipakai: ${pdfText(report.sourcesUsed.join(", "))}.`);
  if (report.sourcesSkipped.length > 0) w.paragraph(`Sumber yang dilewati: ${pdfText(report.sourcesSkipped.join(", "))}.`);
}

function writeThreatIntel(w: OfficialPdfWriter, report: ThreatIntelReport): void {
  w.heading("Ringkasan Reputasi Indikator");
  w.table({
    head: [["Atribut", "Nilai"]],
    body: [
      ["Indikator (defang)", defangIndicator(report.normalizedTarget)],
      ["Jenis", report.indicatorKind.toUpperCase()],
      ["Reputasi", report.reputationStatus.toUpperCase()],
      ["Skor Risiko", `${report.riskScore}/100`],
      ["Waktu Pemeriksaan", formatDateId(report.scannedAt)],
    ],
    columnStyles: LABEL_COLUMN,
    didParseCell: colorColumn(1, reputationColor),
  });
  if (report.demoFallbackActive && report.demoFallbackNotice) w.paragraph(`Catatan: ${report.demoFallbackNotice}`, { bold: true });

  w.heading("Sinyal Ancaman");
  if (report.indicators.length === 0) {
    w.paragraph("Tidak ada sinyal ancaman yang terdeteksi.");
  } else {
    w.table({
      head: [["Tingkat", "Kategori", "Sinyal", "Rincian"]],
      body: report.indicators.map((item) => [SEVERITY_TEXT[item.severity], item.category, pdfText(item.title), pdfText(item.detail)]),
      columnStyles: { 0: { cellWidth: 18, fontStyle: "bold" }, 1: { cellWidth: 24 }, 2: { cellWidth: 50, fontStyle: "bold" }, 3: { cellWidth: "auto" } },
      didParseCell: colorColumn(0, severityColor),
    });
  }

  if (report.threatFeeds.length > 0) {
    w.heading("Intelijen Ancaman Eksternal");
    w.table({
      head: [["Penyedia", "Mode", "Ditandai", "Ringkasan"]],
      body: report.threatFeeds.map((feed) => [
        feed.provider,
        feed.mode === "live_api" ? "API langsung" : "Heuristik lokal",
        feed.queried ? yesNo(feed.flagged) : "Tidak diperiksa",
        pdfText(
          [feed.verdictSummary, feed.stats ? `berbahaya ${feed.stats.malicious}, mencurigakan ${feed.stats.suspicious}, aman ${feed.stats.harmless}` : "", feed.error ?? ""]
            .filter(Boolean)
            .join(" | "),
        ),
      ]),
      columnStyles: { 0: { cellWidth: 40, fontStyle: "bold" }, 1: { cellWidth: 26 }, 2: { cellWidth: 22 } },
    });
  }

  const whois = report.whoisRdap;
  const dns = report.dns;
  if (whois || dns) {
    w.heading("WHOIS/RDAP & DNS");
    const rows: string[][] = [];
    if (whois) {
      rows.push(["Registrar", pdfText(whois.registrar, "Tidak diketahui")]);
      rows.push(["Tanggal Registrasi", pdfText(whois.registrationDate)]);
      rows.push(["Umur Domain", whois.domainAgeDays === null ? "Tidak diketahui" : `${whois.domainAgeDays} hari`]);
    }
    if (dns) {
      rows.push(["DNS A", pdfText(dns.a.join(", "))]);
      rows.push(["DNS MX", pdfText(dns.mx.join(", "))]);
    }
    w.table({ head: [["Atribut", "Nilai"]], body: rows, columnStyles: LABEL_COLUMN });
  }

  const trace = report.redirectTrace;
  if (trace?.traced && trace.hops.length > 0) {
    w.heading("Jejak Pengalihan");
    w.table({
      head: [["Lompatan", "URL (defang)", "Status", "Catatan"]],
      body: trace.hops.map((hop) => [
        String(hop.hop),
        defangIndicator(hop.url),
        hop.statusCode === null ? "-" : String(hop.statusCode),
        pdfText([hop.protocolDowngrade ? "Turun ke HTTP" : "", hop.crossDomainJump ? "Pindah domain" : "", hop.note ?? ""].filter(Boolean).join(", "), "-"),
      ]),
      columnStyles: { 0: { cellWidth: 18, halign: "center" }, 1: { cellWidth: 92 } },
    });
  }

  w.heading("Catatan & Batasan");
  w.paragraph("Indikator ditulis dalam bentuk defang (hxxp, [.]) agar tidak bisa diklik. Reputasi dihitung dari sumber intelijen dan heuristik pada waktu pemeriksaan dan bisa berubah.");
}

function writeThreatBatch(w: OfficialPdfWriter, batch: BulkThreatBatchReport): void {
  w.heading("Ringkasan Pemeriksaan");
  w.table({
    head: [["Ukuran", "Jumlah"]],
    body: [
      ["Total indikator", String(batch.summary.total)],
      ["Aman", String(batch.summary.aman)],
      ["Mencurigakan", String(batch.summary.mencurigakan)],
      ["Berbahaya", String(batch.summary.berbahaya)],
      ["Diblokir atau gagal", String(batch.summary.blockedOrError)],
      ["Waktu Pemeriksaan", formatDateId(batch.scannedAt)],
    ],
    columnStyles: { 0: { cellWidth: 82, fontStyle: "bold" }, 1: { halign: "center" } },
  });

  w.heading("Hasil per Indikator");
  w.table({
    head: [["Indikator (defang)", "Jenis", "Reputasi", "Skor", "Catatan"]],
    body: batch.items.map((item) => [
      defangIndicator(item.indicator),
      item.report?.indicatorKind.toUpperCase() ?? "-",
      item.report ? item.report.reputationStatus.toUpperCase() : item.status === "blocked" ? "DIBLOKIR" : "GAGAL",
      item.report ? `${item.report.riskScore}/100` : "-",
      pdfText(item.errorMessage ?? item.report?.indicators[0]?.title, "-"),
    ]),
    columnStyles: { 0: { cellWidth: 62, fontStyle: "bold" }, 2: { fontStyle: "bold" }, 3: { halign: "center" } },
    didParseCell: colorColumn(2, reputationColor),
  });

  w.heading("Catatan & Batasan");
  w.paragraph("Indikator ditulis dalam bentuk defang agar tidak bisa diklik. Alamat internal dan cadangan diblokir oleh pengaman SSRF dan tidak diperiksa.");
}

/** The official PDF for the Web Security module: website audit, single indicator, or bulk indicators. */
export async function buildWebSecurityOfficialPdf(bundle: UnifiedWebSecurityScanBundle): Promise<{ doc: jsPDF; fileName: string }> {
  const day = compactDate(bundle.scannedAt);
  const documentId = `WEB-${day}-${computeShortRefHex(`${bundle.targetLabel}|${bundle.scannedAt}`)}`;
  const generatedAt = formatDateId(bundle.scannedAt);
  const slug = fileSlug(bundle.websiteReport?.finalUrl ?? bundle.threatIntel?.normalizedTarget ?? bundle.targetLabel);

  let writer: OfficialPdfWriter;
  if (bundle.websiteReport) {
    const report = bundle.websiteReport;
    writer = await startOfficialPdf({
      kicker: "GUARDIANS SOC - Laporan Teknis Audit Keamanan Web (Pasif)",
      title: "Laporan Audit Keamanan Web",
      subtitle: `Skor: ${report.securityScore}/100 (Nilai ${report.grade}) | ${report.findings.length} temuan | OWASP Top 10 & ASVS`,
      documentId,
      generatedAt,
    });
    writeWebsiteAudit(writer, report);
  } else if (bundle.threatBatch) {
    writer = await startOfficialPdf({
      kicker: "GUARDIANS SOC - Laporan Reputasi Indikator Ancaman",
      title: "Laporan Pemeriksaan Indikator Massal",
      subtitle: `${bundle.threatBatch.summary.total} indikator | ${bundle.threatBatch.summary.berbahaya} berbahaya`,
      documentId,
      generatedAt,
    });
    writeThreatBatch(writer, bundle.threatBatch);
  } else if (bundle.threatIntel) {
    writer = await startOfficialPdf({
      kicker: "GUARDIANS SOC - Laporan Reputasi Indikator Ancaman",
      title: "Laporan Reputasi Ancaman",
      subtitle: `Reputasi: ${bundle.threatIntel.reputationStatus.toUpperCase()} | Skor Risiko: ${bundle.threatIntel.riskScore}/100`,
      documentId,
      generatedAt,
    });
    writeThreatIntel(writer, bundle.threatIntel);
  } else {
    throw new Error("Web security bundle has no report to print");
  }

  stampCleanFooters(writer.doc, documentId);
  return { doc: writer.doc, fileName: `GUARDIANS-Keamanan-Web-${slug}-${day}.pdf` };
}
