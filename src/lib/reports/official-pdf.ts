import type { jsPDF } from "jspdf";
import { LEVEL_LABEL, type PlainSummary } from "@/components/command-center/plain-language";
import type { CommandBriefing } from "@/features/command-center/briefing";
import type { CommandStats } from "@/features/command-center/stats";
import { SCAN_MODULE_LABEL } from "@/features/scan-history/labels";
import type { OsHardeningReport } from "@/features/os-hardening/types";
import type {
  OsintPhishingResult,
  PhishingScoreFactor,
} from "@/features/osint-phishing/types";
import { VERDICT_TEXT } from "@/features/qr-phishing/labels";
import type { QrLinkReport, QrSourceResult } from "@/features/qr-phishing/types";
import type { AiScanSummary } from "@/lib/ai/scan-summarizer";
import type { MalwareScanReport } from "@/lib/tools/malware-scan";
import type { OsintExternalIntel } from "@/lib/tools/threat-intel-enrichment";

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 16;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FOOTER_SAFE_Y = PAGE_H - 18;

// Clean editorial monochrome + single slate-blue accent palette
const INK_PRIMARY: [number, number, number] = [15, 23, 42];
const INK_BODY: [number, number, number] = [30, 41, 59];
const INK_MUTED: [number, number, number] = [100, 116, 139];
const RULE_LINE: [number, number, number] = [203, 213, 225];
const ROW_ALT: [number, number, number] = [248, 250, 252];
const HEADER_BG: [number, number, number] = [241, 245, 249];
const ACCENT_BLUE: [number, number, number] = [3, 105, 161];
const STATUS_PASS: [number, number, number] = [21, 128, 61];
const STATUS_WARN: [number, number, number] = [180, 83, 9];
const STATUS_FAIL: [number, number, number] = [190, 18, 60];

type AutoTableFn = (doc: jsPDF, options: Record<string, unknown>) => void;

interface JsPdfWithAutoTable extends jsPDF {
  lastAutoTable?: { finalY?: number };
}

function pdfText(value: string | null | undefined, fallback = "-"): string {
  if (!value) return fallback;
  return (
    value
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u2022/g, "-")
      .replace(/\u2192/g, "->")
      .replace(/\u2265/g, ">=")
      .replace(/\u2264/g, "<=")
      .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, " ")
      .replace(/\s+\n/g, "\n")
      .trim() || fallback
  );
}

function formatDateId(isoOrDate?: string | Date | null): string {
  const dt = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(dt.getTime())) {
    return `${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC`;
  }
  return dt.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

async function loadPdfModules(): Promise<{
  JsPDF: typeof jsPDF;
  autoTable: AutoTableFn;
}> {
  const [{ jsPDF: JsPDFCtor }, autoTableMod] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const autoTable = (autoTableMod.default ?? autoTableMod.autoTable) as AutoTableFn;
  return { JsPDF: JsPDFCtor, autoTable };
}

function ensureSpace(doc: jsPDF, currentY: number, neededMm: number): number {
  if (currentY + neededMm > FOOTER_SAFE_Y) {
    doc.addPage();
    return 18;
  }
  return currentY;
}

/**
 * Formal Indonesian institutional letterhead (Kop Laporan) with crisp vector shield emblem
 * and classic double-line separator (thick + thin), keeping the body clean white.
 */
function drawDocumentHeader(
  doc: jsPDF,
  params: {
    kicker: string;
    title: string;
    subtitle: string;
    documentId: string;
    generatedAt: string;
  },
): number {
  // Vector Shield Emblem on the left (16mm..32mm, y=11.5mm..29.5mm)
  const cx = MARGIN_X + 8.5;
  const topY = 12;
  doc.setFillColor(...INK_PRIMARY);
  doc.setDrawColor(...INK_PRIMARY);
  doc.setLineWidth(0.35);
  doc.lines(
    [
      [7.5, 2.2],
      [0, 6.8],
      [-7.5, 7.8],
      [-7.5, -7.8],
      [0, -6.8],
      [7.5, -2.2],
    ],
    cx,
    topY,
    [1, 1],
    "FD",
    true,
  );

  // Inner subtle sky-blue border accent on shield
  doc.setDrawColor(...ACCENT_BLUE);
  doc.setLineWidth(0.45);
  doc.lines(
    [
      [5.8, 1.7],
      [0, 5.4],
      [-5.8, 6.0],
      [-5.8, -6.0],
      [0, -5.4],
      [5.8, -1.7],
    ],
    cx,
    topY + 1.8,
    [1, 1],
    "S",
    true,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text("G", cx, topY + 10.6, { align: "center" });

  // Institutional Kop Text Block (centered across remaining header width)
  const kopCenterX = MARGIN_X + 20 + (CONTENT_W - 20) / 2;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...ACCENT_BLUE);
  doc.text("GUARDIANS HYBRID SECURITY OPERATIONS CENTER (CSOC)", kopCenterX, 15.2, {
    align: "center",
  });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...INK_PRIMARY);
  doc.text("UNIT AUDIT KEAMANAN SISTEM & FORENSIK DIGITAL (DFIR)", kopCenterX, 20.6, {
    align: "center",
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(...INK_MUTED);
  doc.text(
    "Standar Pemeriksaan: CIS Benchmark, ISO/IEC 27001:2022 A.8, SPBE & MITRE ATT&CK Framework",
    kopCenterX,
    25.2,
    { align: "center" },
  );
  doc.text(pdfText(params.kicker), kopCenterX, 29.0, { align: "center" });

  // Classic Official Double-Line Kop Separator (thick top + thin bottom)
  doc.setDrawColor(...INK_PRIMARY);
  doc.setLineWidth(0.85);
  doc.line(MARGIN_X, 32.8, PAGE_W - MARGIN_X, 32.8);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, 34.1, PAGE_W - MARGIN_X, 34.1);

  // Report Title & Reference Metadata Strip
  let y = 41.2;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12.2);
  doc.setTextColor(...INK_PRIMARY);
  doc.text(pdfText(params.title).toUpperCase(), PAGE_W / 2, y, { align: "center" });

  y += 4.8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.4);
  doc.setTextColor(...INK_BODY);
  doc.text(pdfText(params.subtitle), PAGE_W / 2, y, { align: "center" });

  y += 5.4;
  doc.setFont("courier", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(...INK_MUTED);
  doc.text(`No. Referensi: ${pdfText(params.documentId)}`, MARGIN_X, y);
  doc.text(`Tanggal Laporan: ${pdfText(params.generatedAt)}`, PAGE_W - MARGIN_X, y, {
    align: "right",
  });

  y += 2.8;
  doc.setDrawColor(...RULE_LINE);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, y, PAGE_W - MARGIN_X, y);

  return y + 6.5;
}

function drawSectionTitle(doc: jsPDF, y: number, num: string, title: string): number {
  const nextY = ensureSpace(doc, y, 14);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...INK_PRIMARY);
  doc.text(`${num}. ${pdfText(title)}`, MARGIN_X, nextY);

  doc.setDrawColor(...RULE_LINE);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, nextY + 2, PAGE_W - MARGIN_X, nextY + 2);
  return nextY + 6;
}

function drawParagraph(
  doc: jsPDF,
  y: number,
  text: string,
  options?: { bold?: boolean; fontSize?: number; indentMm?: number },
): number {
  const fontSize = options?.fontSize ?? 8.5;
  const indent = options?.indentMm ?? 0;
  doc.setFont("helvetica", options?.bold ? "bold" : "normal");
  doc.setFontSize(fontSize);
  doc.setTextColor(...INK_BODY);

  const lines = doc.splitTextToSize(pdfText(text), CONTENT_W - indent) as string[];
  const lineH = fontSize * 0.48;
  let cursor = y;

  for (const line of lines) {
    cursor = ensureSpace(doc, cursor, lineH + 2);
    doc.text(line, MARGIN_X + indent, cursor);
    cursor += lineH;
  }

  return cursor + 2.5;
}

function drawCodeBlock(doc: jsPDF, y: number, title: string, code: string): number {
  let cursor = ensureSpace(doc, y, 16);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...INK_PRIMARY);
  doc.text(pdfText(title), MARGIN_X, cursor);
  cursor += 4;

  doc.setFont("courier", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...INK_BODY);

  const rawLines = pdfText(code).split("\n").slice(0, 80);
  const wrappedLines: string[] = [];
  for (const raw of rawLines) {
    const parts = doc.splitTextToSize(raw || " ", CONTENT_W - 6) as string[];
    wrappedLines.push(...parts);
  }

  const lineH = 3.4;
  for (const line of wrappedLines) {
    if (cursor + lineH > FOOTER_SAFE_Y) {
      doc.addPage();
      cursor = 18;
      doc.setFont("courier", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...INK_BODY);
    }
    doc.text(line, MARGIN_X + 3, cursor);
    cursor += lineH;
  }

  return cursor + 4;
}

function getStatusColor(text: string): [number, number, number] | null {
  const upper = text.trim().toUpperCase();
  if (
    upper === "PATUH" ||
    upper === "PASS" ||
    upper === "NORMAL" ||
    upper === "AMAN" ||
    upper === "BENIGN" ||
    upper === "BERSIH"
  ) {
    return STATUS_PASS;
  }
  if (
    upper === "PERLU CEK" ||
    upper === "WARN" ||
    upper === "SUSPICIOUS" ||
    upper === "MEDIUM"
  ) {
    return STATUS_WARN;
  }
  if (
    upper === "GAGAL" ||
    upper === "FAIL" ||
    upper === "CURIGA" ||
    upper === "CURIGA PACKED" ||
    upper === "MALICIOUS" ||
    upper === "CRITICAL" ||
    upper === "HIGH" ||
    upper === "TERDETEKSI"
  ) {
    return STATUS_FAIL;
  }
  return null;
}

function baseTableOptions(startY: number) {
  return {
    startY,
    margin: { left: MARGIN_X, right: MARGIN_X, bottom: 18 },
    theme: "grid" as const,
    styles: {
      font: "helvetica",
      fontSize: 7.8,
      cellPadding: 2.3,
      textColor: INK_BODY,
      lineColor: RULE_LINE,
      lineWidth: 0.2,
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: HEADER_BG,
      textColor: INK_PRIMARY,
      fontStyle: "bold",
      lineColor: RULE_LINE,
      lineWidth: 0.25,
    },
    alternateRowStyles: {
      fillColor: ROW_ALT,
    },
  };
}

function stampCleanFooters(doc: jsPDF, documentId: string): void {
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...RULE_LINE);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X, PAGE_H - 13, PAGE_W - MARGIN_X, PAGE_H - 13);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...INK_MUTED);
    doc.text(
      `GUARDIANS Technical Audit & Forensics Report | Ref: ${pdfText(documentId)}`,
      MARGIN_X,
      PAGE_H - 8.5,
    );
    doc.text(`Halaman ${page} dari ${totalPages}`, PAGE_W - MARGIN_X, PAGE_H - 8.5, {
      align: "right",
    });
  }
}

export async function buildOsHardeningOfficialPdf(params: {
  report: OsHardeningReport;
  aiSummary: AiScanSummary | null;
  scanSourceLabel: string;
}): Promise<{ doc: jsPDF; fileName: string }> {
  const { report, aiSummary, scanSourceLabel } = params;
  const { JsPDF, autoTable } = await loadPdfModules();
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" }) as JsPdfWithAutoTable;

  const evidenceId =
    report.hostForensics?.evidenceId ??
    `EVD-HOST-${report.hostname.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase() || "UNIT"}`;
  const digest = report.hostForensics?.snapshotSha256 ?? "-";
  const generatedAt = formatDateId(report.hostForensics?.collectedAtUtc);

  let y = drawDocumentHeader(doc, {
    kicker: "GUARDIANS SOC - Laporan Teknis Audit & Forensik Host",
    title: `Laporan Audit OS Hardening & DFIR: ${report.hostname}`,
    subtitle: `${report.osVersion} (${report.osFamily.toUpperCase()}) | ${
      report.assetProfile === "workstation" ? "Komputer / Laptop Pegawai" : "Server Instansi"
    }`,
    documentId: evidenceId,
    generatedAt,
  });

  // 1. Ringkasan Hasil & Identitas Perangkat
  y = drawSectionTitle(doc, y, "1", "Ringkasan Hasil & Identitas Perangkat");
  autoTable(doc, {
    ...baseTableOptions(y),
    head: [["Parameter Audit", "Hasil Rincian"]],
    body: [
      ["Nama Perangkat (Hostname)", pdfText(report.hostname)],
      ["Sistem Operasi & Profil", `${pdfText(report.osVersion)} (${report.osFamily.toUpperCase()} / ${report.assetProfile})`],
      ["Sumber Pemeriksaan", pdfText(scanSourceLabel)],
      [
        "Skor Kepatuhan CIS",
        `${report.complianceScore} / 100 (${pdfText(report.executiveBrief.readinessLabel)}) | Proyeksi setelah perbaikan: ${report.executiveBrief.projectedScoreAfterHardening}/100 (+${report.executiveBrief.scoreGain})`,
      ],
      [
        "Rekap Status Kontrol",
        `Patuh: ${report.passedCount} | Perlu Cek: ${report.warnCount} | Gagal: ${report.failedCount} (Total ${report.controls.length} kontrol)`,
      ],
      [
        "Ringkasan Forensik Host (DFIR)",
        report.hostForensics
          ? `${report.hostForensics.startupEntries.length} entri autostart, ${report.hostForensics.localAdmins.length} akun Admin lokal, ${report.hostForensics.establishedConnections.length} koneksi TCP aktif, ${report.hostForensics.suspiciousCount} indikasi mencurigakan`
          : "Belum tersedia pada snapshot ini",
      ],
      ["Stempel Integritas (SHA-256)", pdfText(digest)],
    ],
    columnStyles: {
      0: { cellWidth: 52, fontStyle: "bold" },
      1: { cellWidth: "auto" },
    },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 6;

  // 2. Ringkasan Analisis & Risiko Utama
  y = drawSectionTitle(doc, y, "2", "Rincian Analisis & Rekomendasi Prioritas");
  y = drawParagraph(doc, y, aiSummary?.summary ?? report.executiveBrief.headline);

  if (report.executiveBrief.topBusinessRisks.length > 0) {
    y = drawParagraph(doc, y, "Risiko Utama yang Ditemukan:", { bold: true, fontSize: 8.3 });
    for (const risk of report.executiveBrief.topBusinessRisks) {
      y = drawParagraph(doc, y, `- ${risk}`, { fontSize: 8.1, indentMm: 3 });
    }
  }

  if (aiSummary && aiSummary.recommendedActions.length > 0) {
    y = drawParagraph(doc, y, "Langkah Perbaikan yang Disarankan:", { bold: true, fontSize: 8.3 });
    aiSummary.recommendedActions.forEach((act, idx) => {
      y = drawParagraph(doc, y, `${idx + 1}. ${act}`, { fontSize: 8.1, indentMm: 3 });
    });
  }

  if (report.executiveBrief.standardsCoverage.length > 0) {
    autoTable(doc, {
      ...baseTableOptions(y + 1),
      head: [["Standar Kepatuhan", "Patuh", "Total Kontrol", "Cakupan (%)"]],
      body: report.executiveBrief.standardsCoverage.map((s) => [
        pdfText(s.standard),
        String(s.passed),
        String(s.total),
        `${s.percent}%`,
      ]),
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // 3. Rincian Lengkap Seluruh Kontrol Audit
  y = drawSectionTitle(
    doc,
    y,
    "3",
    `Rincian Lengkap Audit Kontrol Keamanan (${report.controls.length} Kontrol)`,
  );
  autoTable(doc, {
    ...baseTableOptions(y),
    head: [["Kode CIS", "Kontrol Keamanan", "Status", "Risiko", "Bukti Nyata, Dampak & Saran Perbaikan"]],
    body: report.controls.map((c) => {
      const detailParts = [`Bukti: ${c.evidence}`];
      if (c.status !== "pass") {
        detailParts.push(`Dampak: ${c.businessImpact}`);
        detailParts.push(`Perbaikan: ${c.remediation}`);
        if (c.remediationCommand) {
          detailParts.push(`Perintah: ${c.remediationCommand}`);
        }
      }
      return [
        pdfText(c.controlId),
        pdfText(c.title),
        c.status === "pass" ? "PATUH" : c.status === "warn" ? "PERLU CEK" : "GAGAL",
        c.severity.toUpperCase(),
        pdfText(detailParts.join("\n")),
      ];
    }),
    columnStyles: {
      0: { cellWidth: 25, font: "courier", fontSize: 7 },
      1: { cellWidth: 36, fontStyle: "bold" },
      2: { cellWidth: 19, fontStyle: "bold", halign: "center" },
      3: { cellWidth: 17, halign: "center" },
      4: { cellWidth: "auto", fontSize: 7.4 },
    },
    didParseCell: (data: {
      section: string;
      column: { index: number };
      cell: { text: string[]; styles: { textColor?: [number, number, number] } };
    }) => {
      if (data.section === "body" && (data.column.index === 2 || data.column.index === 3)) {
        const col = getStatusColor(data.cell.text.join(" "));
        if (col) data.cell.styles.textColor = col;
      }
    },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 6;

  let secNum = 4;

  // Port TCP Terbuka
  if (report.exposedPorts.length > 0) {
    y = drawSectionTitle(
      doc,
      y,
      String(secNum),
      `Rincian Port TCP Terbuka ke Jaringan (${report.exposedPorts.length} Port)`,
    );
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["Port", "Layanan", "Risiko", "Rekomendasi Pengamanan"]],
      body: report.exposedPorts.map((p) => [
        String(p.port),
        pdfText(p.service),
        p.risk.toUpperCase(),
        pdfText(p.recommendation),
      ]),
      columnStyles: {
        0: { cellWidth: 18, font: "courier", fontStyle: "bold" },
        1: { cellWidth: 30 },
        2: { cellWidth: 20, fontStyle: "bold", halign: "center" },
        3: { cellWidth: "auto" },
      },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // Kerentanan CVE Paket (jika ada)
  if (report.cveFindings.length > 0) {
    y = drawSectionTitle(
      doc,
      y,
      String(secNum),
      `Rincian Kerentanan Paket CVE (${report.cveFindings.length} Temuan)`,
    );
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["ID Kerentanan", "Paket & Versi", "Ringkasan"]],
      body: report.cveFindings.map((v) => [
        pdfText(v.vulnId),
        `${pdfText(v.packageName)}@${pdfText(v.version)}`,
        pdfText(v.summary),
      ]),
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // Rincian Forensik Host (DFIR)
  y = drawSectionTitle(doc, y, String(secNum), "Rincian Forensik Host (Live DFIR Triage)");
  secNum += 1;
  if (report.hostForensics) {
    const hf = report.hostForensics;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["Artefak Forensik Host", "Hasil Rincian"]],
      body: [
        ["Evidence ID", pdfText(hf.evidenceId)],
        ["Waktu Akuisisi UTC", pdfText(hf.collectedAtUtc)],
        [
          "Anggota Grup Administrators Lokal",
          hf.localAdmins.length > 0
            ? hf.localAdmins.join(", ")
            : "Tidak terbaca (memerlukan Run as Administrator pada scanner)",
        ],
        [
          "Windows Security Event Log (24 Jam)",
          hf.securityEvents.status === "ok"
            ? `Gagal Login (Event 4625): ${hf.securityEvents.failedLogins24h} | Akun Baru (Event 4720): ${hf.securityEvents.newAccounts24h} | Log Dihapus (Event 1102): ${hf.securityEvents.logCleared24h}`
            : "Tidak terbaca (memerlukan Run as Administrator pada scanner)",
        ],
        ["Total Indikasi Mencurigakan", `${hf.suspiciousCount} temuan`],
      ],
      columnStyles: { 0: { cellWidth: 56, fontStyle: "bold" }, 1: { cellWidth: "auto" } },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 5;

    if (hf.startupEntries.length > 0) {
      autoTable(doc, {
        ...baseTableOptions(y),
        head: [["Lokasi Autostart", "Nama Entri", "Status", "Perintah / Jalur Eksekusi"]],
        body: hf.startupEntries.map((e) => [
          pdfText(e.location),
          pdfText(e.name),
          e.suspicious ? "CURIGA" : "NORMAL",
          pdfText(e.reason ? `${e.command}\nAlasan: ${e.reason}` : e.command),
        ]),
        columnStyles: {
          0: { cellWidth: 26, font: "courier", fontSize: 7 },
          1: { cellWidth: 32, fontStyle: "bold" },
          2: { cellWidth: 18, fontStyle: "bold", halign: "center" },
          3: { cellWidth: "auto", font: "courier", fontSize: 7 },
        },
        didParseCell: (data: {
          section: string;
          column: { index: number };
          cell: { text: string[]; styles: { textColor?: [number, number, number] } };
        }) => {
          if (data.section === "body" && data.column.index === 2) {
            const col = getStatusColor(data.cell.text.join(" "));
            if (col) data.cell.styles.textColor = col;
          }
        },
      });
      y = (doc.lastAutoTable?.finalY ?? y) + 5;
    }

    if (hf.establishedConnections.length > 0) {
      autoTable(doc, {
        ...baseTableOptions(y),
        head: [["Alamat Remote TCP", "Layanan", "Status", "Catatan Forensik"]],
        body: hf.establishedConnections.map((c) => [
          `${c.remoteAddress}:${c.remotePort}`,
          pdfText(c.serviceHint),
          c.suspicious ? "CURIGA" : "NORMAL",
          pdfText(c.reason ?? "Koneksi TCP keluar aktif."),
        ]),
        columnStyles: {
          0: { cellWidth: 42, font: "courier", fontSize: 7.4 },
          1: { cellWidth: 26 },
          2: { cellWidth: 18, fontStyle: "bold", halign: "center" },
          3: { cellWidth: "auto" },
        },
      });
      y = (doc.lastAutoTable?.finalY ?? y) + 5;
    }
  } else {
    y = drawParagraph(
      doc,
      y,
      "Data forensik host tidak tersedia pada snapshot ini. Jalankan Guardians-OS-Scanner.exe v1.2 untuk akuisisi DFIR.",
    );
  }

  // Lampiran Skrip Perbaikan
  if (report.remediationScript.controlCount > 0 && report.remediationScript.content) {
    y = drawSectionTitle(
      doc,
      y,
      String(secNum),
      `Lampiran Rincian Skrip Perbaikan (${report.remediationScript.fileName})`,
    );
    drawCodeBlock(
      doc,
      y,
      `Skrip perbaikan untuk ${report.remediationScript.controlCount} kontrol (terapkan setelah tinjauan HITL):`,
      report.remediationScript.content,
    );
  }

  stampCleanFooters(doc, evidenceId);
  const safeHost = report.hostname.replace(/[^a-zA-Z0-9._-]/g, "_") || "host";
  return { doc, fileName: `GUARDIANS-Laporan-Hardening-${safeHost}.pdf` };
}

export async function downloadOsHardeningOfficialPdf(params: {
  report: OsHardeningReport;
  aiSummary: AiScanSummary | null;
  scanSourceLabel: string;
}): Promise<void> {
  const { doc, fileName } = await buildOsHardeningOfficialPdf(params);
  doc.save(fileName);
}

export async function buildMalwareOfficialPdf(params: {
  report: MalwareScanReport;
  aiSummary: AiScanSummary | null;
}): Promise<{ doc: jsPDF; fileName: string }> {
  const { report, aiSummary } = params;
  const { JsPDF, autoTable } = await loadPdfModules();
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" }) as JsPdfWithAutoTable;

  const evidenceId =
    report.chainOfCustody?.evidenceId ?? `EVD-MAL-${report.sha256.slice(0, 12).toUpperCase()}`;
  const bi = report.binaryInspection;
  const generatedAt = formatDateId(report.chainOfCustody?.acquiredAtUtc);

  let y = drawDocumentHeader(doc, {
    kicker: "GUARDIANS SOC - Laporan Teknis Analisis Malware & Forensik Berkas",
    title: `Laporan Analisis Berkas: ${report.fileName}`,
    subtitle: `Verdict: ${report.verdict.toUpperCase()} | Skor Risiko: ${report.riskScore}/100 | Analisis Statis Read-Only`,
    documentId: evidenceId,
    generatedAt,
  });

  // 1. Rincian Identitas Sampel & Integritas Kriptografi
  y = drawSectionTitle(doc, y, "1", "Rincian Identitas Sampel & Integritas Kriptografi");
  autoTable(doc, {
    ...baseTableOptions(y),
    head: [["Atribut Sampel", "Nilai Rincian"]],
    body: [
      ["Nama Berkas", pdfText(report.fileName)],
      ["Verdict & Skor Risiko", `${report.verdict.toUpperCase()} (${report.riskScore} / 100)`],
      ["SHA-256", report.sha256],
      ["SHA-1", bi?.sha1 ?? "Tidak tersedia (mode hash lookup)"],
      ["MD5", bi?.md5 ?? "Tidak tersedia (mode hash lookup)"],
      ["Tipe File (Magic Bytes)", bi ? `${bi.detectedMagicType} (Hex: ${bi.magicHex})` : "-"],
      [
        "Ukuran & Entropi Shannon",
        bi
          ? `${bi.fileSizeBytes.toLocaleString("id-ID")} byte | Entropi: ${bi.shannonEntropy.toFixed(2)} / 8.0 (${bi.highEntropyPacked ? "Terindikasi Packed/Terenkripsi" : "Normal"})`
          : "-",
      ],
      [
        "Deteksi Manipulasi Nama/Ekstensi",
        bi
          ? `Extension Spoofing: ${bi.extensionSpoofingDetected ? "YA" : "Tidak"} | RTLO Spoofing: ${bi.rtloSpoofingDetected ? "YA" : "Tidak"} | EICAR: ${bi.eicarDetected ? "YA" : "Tidak"}`
          : "-",
      ],
    ],
    columnStyles: {
      0: { cellWidth: 52, fontStyle: "bold" },
      1: { cellWidth: "auto" },
    },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 6;

  // 2. Ringkasan Analisis AI SOC & Rekomendasi
  y = drawSectionTitle(doc, y, "2", "Rincian Analisis AI SOC & Rekomendasi Aksi");
  y = drawParagraph(
    doc,
    y,
    aiSummary?.summary ??
      `Sampel ${report.fileName} menghasilkan verdict ${report.verdict.toUpperCase()} dengan skor risiko ${report.riskScore}/100.`,
  );
  if (aiSummary && aiSummary.recommendedActions.length > 0) {
    y = drawParagraph(doc, y, "Tindakan yang Direkomendasikan:", { bold: true, fontSize: 8.3 });
    aiSummary.recommendedActions.forEach((act, idx) => {
      y = drawParagraph(doc, y, `${idx + 1}. ${act}`, { fontSize: 8.1, indentMm: 3 });
    });
  }

  // 3. Rincian Intelijen Ancaman Multi-Engine
  y = drawSectionTitle(doc, y, "3", "Rincian Intelijen Ancaman Global (Multi-Engine)");
  autoTable(doc, {
    ...baseTableOptions(y),
    head: [["Sumber Intelijen", "Status", "Rincian Temuan"]],
    body: [
      [
        "VirusTotal (70+ AV)",
        report.virusTotal.found
          ? report.virusTotal.malicious > 0
            ? "TERDETEKSI"
            : "AMAN"
          : "TIDAK TERINDEKS",
        report.virusTotal.found
          ? `Malicious: ${report.virusTotal.malicious} | Suspicious: ${report.virusTotal.suspicious} | Harmless: ${report.virusTotal.harmless} | Undetected: ${report.virusTotal.undetected}${report.virusTotal.popularThreatLabel ? ` | Label: ${report.virusTotal.popularThreatLabel}` : ""}`
          : pdfText(report.virusTotal.error ?? "Hash belum tercatat pada database VirusTotal."),
      ],
      [
        "MalwareBazaar (abuse.ch)",
        report.malwareBazaar.found ? "TERDETEKSI" : "BERSIH",
        report.malwareBazaar.found
          ? `Signature: ${report.malwareBazaar.signature ?? "-"} | Tipe: ${report.malwareBazaar.fileType ?? "-"} | First Seen: ${report.malwareBazaar.firstSeen ?? "-"} | Tags: ${report.malwareBazaar.tags.join(", ") || "-"}`
          : pdfText(report.malwareBazaar.error ?? "Tidak tercatat pada MalwareBazaar."),
      ],
      [
        "ThreatFox IOC (abuse.ch)",
        report.threatFox?.found ? "TERDETEKSI" : "BERSIH",
        report.threatFox?.found
          ? `Malware: ${report.threatFox.malware ?? "-"} | Tipe: ${report.threatFox.threatType ?? "-"} | Confidence: ${report.threatFox.confidenceLevel ?? "-"}%`
          : pdfText(report.threatFox?.error ?? "Tidak tercatat pada ThreatFox."),
      ],
    ],
    columnStyles: {
      0: { cellWidth: 42, fontStyle: "bold" },
      1: { cellWidth: 28, fontStyle: "bold", halign: "center" },
      2: { cellWidth: "auto" },
    },
    didParseCell: (data: {
      section: string;
      column: { index: number };
      cell: { text: string[]; styles: { textColor?: [number, number, number] } };
    }) => {
      if (data.section === "body" && data.column.index === 1) {
        const col = getStatusColor(data.cell.text.join(" "));
        if (col) data.cell.styles.textColor = col;
      }
    },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 6;

  let secNum = 4;

  // Sinyal Statis, Pola Berbahaya, URLs/IPs & ZIP
  const staticRows: Array<[string, string]> = [
    ...report.staticSignals.map((s): [string, string] => ["Sinyal Statis", pdfText(s)]),
    ...(bi?.suspiciousPatterns ?? []).map((p): [string, string] => ["Pola Biner Curiga", pdfText(p)]),
    ...(bi?.extractedUrls ?? []).map((u): [string, string] => ["URL Tersemat (IOC)", pdfText(u)]),
    ...(bi?.extractedIps ?? []).map((ip): [string, string] => ["IP Tersemat (IOC)", pdfText(ip)]),
  ];
  if (bi?.zipArchive) {
    staticRows.push([
      "Inspeksi Arsip ZIP",
      `Total isi: ${bi.zipArchive.entryCount} berkas | Terproteksi Sandi: ${bi.zipArchive.isPasswordProtected ? "YA" : "Tidak"} | Entri Curiga: ${bi.zipArchive.suspiciousEntries.join(", ") || "Tidak ada"}`,
    ]);
  }

  if (staticRows.length > 0) {
    y = drawSectionTitle(doc, y, String(secNum), "Rincian Sinyal Statis, Pola Biner & IOC Tersemat");
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["Kategori", "Detail Temuan"]],
      body: staticRows,
      columnStyles: { 0: { cellWidth: 38, fontStyle: "bold" }, 1: { cellWidth: "auto" } },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // Forensik Biner PE
  if (bi?.peForensics) {
    const pe = bi.peForensics;
    y = drawSectionTitle(doc, y, String(secNum), "Rincian Forensik Biner Windows PE (.exe / .dll)");
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["Atribut Header PE", "Nilai"]],
      body: [
        ["Arsitektur", pdfText(pe.architecture)],
        ["Subsystem", pdfText(pe.subsystem)],
        [
          "Compile Timestamp (UTC)",
          `${pdfText(pe.compileTimestampUtc, "Tidak valid (0)")}${pe.timestompSuspicious ? " [INDIKASI TIMESTOMPING]" : ""}`,
        ],
        [
          "API Win32 Berisiko Terdeteksi",
          pe.suspiciousImports.length > 0
            ? pe.suspiciousImports.map((i) => `${i.api} (${i.category})`).join(", ")
            : "Tidak ditemukan API injeksi/keylogger berisiko tinggi",
        ],
      ],
      columnStyles: { 0: { cellWidth: 50, fontStyle: "bold" }, 1: { cellWidth: "auto" } },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 4;

    if (pe.sections.length > 0) {
      autoTable(doc, {
        ...baseTableOptions(y),
        head: [["Section", "Virtual Size", "Raw Size", "Entropi", "Status"]],
        body: pe.sections.map((s) => [
          pdfText(s.name),
          `${s.virtualSize.toLocaleString("id-ID")} B`,
          `${s.rawSize.toLocaleString("id-ID")} B`,
          `${s.entropy.toFixed(2)} / 8.0`,
          s.suspicious ? "CURIGA PACKED" : "NORMAL",
        ]),
      });
      y = (doc.lastAutoTable?.finalY ?? y) + 6;
    }
  }

  // Forensik Metadata & EXIF
  if (bi?.documentMetadata) {
    const dm = bi.documentMetadata;
    y = drawSectionTitle(doc, y, String(secNum), `Rincian Forensik Metadata & EXIF (${dm.format})`);
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["Atribut Metadata", "Nilai"]],
      body: [
        ...dm.fields.map((f): [string, string] => [pdfText(f.label), pdfText(f.value)]),
        ...dm.activeContentFlags.map((flag): [string, string] => ["Peringatan Konten Aktif", pdfText(flag)]),
      ],
      columnStyles: { 0: { cellWidth: 52, fontStyle: "bold" }, 1: { cellWidth: "auto" } },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // MITRE ATT&CK
  if (report.mitreTechniques && report.mitreTechniques.length > 0) {
    y = drawSectionTitle(
      doc,
      y,
      String(secNum),
      `Rincian Pemetaan MITRE ATT&CK (${report.mitreTechniques.length} Teknik)`,
    );
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["ID Teknik", "Taktik", "Nama Teknik", "Alasan Deteksi"]],
      body: report.mitreTechniques.map((m) => [
        pdfText(m.techniqueId),
        pdfText(m.tactic),
        pdfText(m.name),
        pdfText(m.reason),
      ]),
      columnStyles: {
        0: { cellWidth: 22, font: "courier", fontStyle: "bold" },
        1: { cellWidth: 28 },
        2: { cellWidth: 40, fontStyle: "bold" },
        3: { cellWidth: "auto" },
      },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // Artefak Strings Forensik
  if (bi?.forensicStrings && bi.forensicStrings.totalArtifacts > 0) {
    const fs = bi.forensicStrings;
    const stringRows: Array<[string, string]> = [
      ...fs.commands.map((v): [string, string] => ["Perintah", pdfText(v)]),
      ...fs.registryKeys.map((v): [string, string] => ["Registry", pdfText(v)]),
      ...fs.filePaths.map((v): [string, string] => ["Path Sistem", pdfText(v)]),
      ...fs.emails.map((v): [string, string] => ["Email", pdfText(v)]),
      ...fs.base64Blobs.map((v): [string, string] => ["Base64", pdfText(v)]),
    ];
    if (stringRows.length > 0) {
      y = drawSectionTitle(
        doc,
        y,
        String(secNum),
        `Rincian Artefak Strings Forensik (${fs.totalArtifacts} Total)`,
      );
      secNum += 1;
      autoTable(doc, {
        ...baseTableOptions(y),
        head: [["Kategori", "Nilai Artefak"]],
        body: stringRows,
        columnStyles: {
          0: { cellWidth: 26, fontStyle: "bold" },
          1: { cellWidth: "auto", font: "courier", fontSize: 7 },
        },
      });
      y = (doc.lastAutoTable?.finalY ?? y) + 6;
    }
  }

  // Lampiran Aturan YARA
  if (report.yaraRule) {
    y = drawSectionTitle(doc, y, String(secNum), "Lampiran Aturan Deteksi YARA (.yar)");
    drawCodeBlock(doc, y, "Aturan YARA otomatis untuk deteksi ulang di EDR / SIEM:", report.yaraRule);
  }

  stampCleanFooters(doc, evidenceId);
  return { doc, fileName: `GUARDIANS-Laporan-Malware-${report.sha256.slice(0, 12)}.pdf` };
}

export async function downloadMalwareOfficialPdf(params: {
  report: MalwareScanReport;
  aiSummary: AiScanSummary | null;
}): Promise<void> {
  const { doc, fileName } = await buildMalwareOfficialPdf(params);
  doc.save(fileName);
}

const QR_SOURCE_LABEL: Record<QrSourceResult["status"], string> = {
  flagged: "TERDETEKSI",
  clean: "BERSIH",
  no_record: "TIDAK TERINDEKS",
  error: "GAGAL",
  inactive: "TIDAK AKTIF",
};

const QR_ACTIONS: Record<QrLinkReport["verdict"], string[]> = {
  malicious: [
    "Jangan membuka tautan dan jangan memindai ulang kode tersebut dengan perangkat pribadi.",
    "Amankan media yang memuat kode (poster, stiker, surat, atau email) sebagai barang bukti.",
    "Ajukan pemblokiran domain tujuan pada gateway atau DNS instansi.",
    "Bila data sudah terlanjur diisi, ganti kata sandi dan hubungi bank atau penyedia layanan.",
  ],
  suspicious: [
    "Tunda membuka tautan sampai pemilik resminya terkonfirmasi lewat kanal lain.",
    "Jangan mengisi kata sandi, OTP, atau data pembayaran pada halaman tujuan.",
    "Periksa ulang tautan setelah beberapa waktu karena reputasi dapat berubah.",
  ],
  benign: [
    "Cocokkan domain tujuan dengan alamat resmi sebelum mengisi data apa pun.",
    "Periksa ulang bila media fisik kode terlihat ditempel atau ditimpa.",
  ],
  unknown: [
    "Perlakukan tautan sebagai belum terverifikasi.",
    "Konfirmasi ke pengirim lewat kanal resmi sebelum membuka tautan.",
  ],
};

export async function buildQrOfficialPdf(report: QrLinkReport): Promise<{ doc: jsPDF; fileName: string }> {
  const { JsPDF, autoTable } = await loadPdfModules();
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" }) as JsPdfWithAutoTable;

  const hashBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(report.inputUrl));
  const urlSha256 = Array.from(new Uint8Array(hashBytes), (b) => b.toString(16).padStart(2, "0")).join("");
  const evidenceId = `EVD-QR-${urlSha256.slice(0, 8).toUpperCase()}`;
  const verdict = VERDICT_TEXT[report.verdict];

  let y = drawDocumentHeader(doc, {
    kicker: "GUARDIANS SOC - Laporan Teknis Pemeriksaan Kode QR (Quishing)",
    title: "Laporan Pemeriksaan Tautan Kode QR",
    subtitle: `Verdict: ${verdict.label.toUpperCase()} | Skor Risiko: ${report.riskScore}/100 | Pemeriksaan Reputasi Tautan`,
    documentId: evidenceId,
    generatedAt: formatDateId(report.scannedAt),
  });

  const labelColumn = { 0: { cellWidth: 52, fontStyle: "bold" }, 1: { cellWidth: "auto" } };
  const colorStatus = (column: number) => (data: {
    section: string;
    column: { index: number };
    cell: { text: string[]; styles: { textColor?: [number, number, number] } };
  }) => {
    if (data.section === "body" && data.column.index === column) {
      const color = getStatusColor(data.cell.text.join(" "));
      if (color) data.cell.styles.textColor = color;
    }
  };
  let section = 0;
  const heading = (title: string) => {
    section += 1;
    y = drawSectionTitle(doc, y, String(section), title);
  };
  const table = (options: Record<string, unknown>) => {
    autoTable(doc, { ...baseTableOptions(y), ...options });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  };

  heading("Rincian Identitas Tautan & Hasil Pemeriksaan");
  table({
    head: [["Atribut Tautan", "Nilai Rincian"]],
    body: [
      ["Isi Kode QR", pdfText(report.inputUrl)],
      ["Tujuan Akhir", pdfText(report.finalUrl)],
      ["Verdict & Skor Risiko", `${verdict.label.toUpperCase()} (${report.riskScore} / 100)`],
      ["Umur Domain", report.domainAgeDays === null ? "Tidak diketahui" : `${report.domainAgeDays} hari`],
      ["Registrar", pdfText(report.registrar, "Tidak diketahui")],
      ["Waktu Pemeriksaan", formatDateId(report.scannedAt)],
      ["SHA-256 Isi Tautan", urlSha256],
    ],
    columnStyles: labelColumn,
  });

  heading("Rincian Analisis & Rekomendasi Aksi");
  y = drawParagraph(doc, y, verdict.advice);
  y = drawParagraph(doc, y, "Tindakan yang Direkomendasikan:", { bold: true, fontSize: 8.3 });
  QR_ACTIONS[report.verdict].forEach((action, index) => {
    y = drawParagraph(doc, y, `${index + 1}. ${action}`, { fontSize: 8.1, indentMm: 3 });
  });

  heading("Rincian Intelijen Ancaman (Multi-Sumber)");
  table({
    head: [["Sumber Intelijen", "Status", "Rincian Temuan"]],
    body: report.sources.map((source) => [
      pdfText(source.name),
      QR_SOURCE_LABEL[source.status],
      pdfText(source.detail),
    ]),
    columnStyles: {
      0: { cellWidth: 42, fontStyle: "bold" },
      1: { cellWidth: 30, fontStyle: "bold", halign: "center" },
      2: { cellWidth: "auto" },
    },
    didParseCell: colorStatus(1),
  });

  if (report.findings.length > 0) {
    heading(`Rincian Temuan Analisis Tautan (${report.findings.length} Temuan)`);
    table({
      head: [["Tingkat", "Temuan", "Rincian"]],
      body: report.findings.map((finding) => [
        pdfText(finding.severity).toUpperCase(),
        pdfText(finding.title),
        pdfText(finding.detail),
      ]),
      columnStyles: {
        0: { cellWidth: 22, fontStyle: "bold", halign: "center" },
        1: { cellWidth: 52, fontStyle: "bold" },
        2: { cellWidth: "auto" },
      },
      didParseCell: colorStatus(0),
    });
  }

  if (report.redirects.length > 0) {
    heading("Rincian Jalur Pengalihan (Redirect Trace)");
    table({
      head: [["No", "Alamat", "Respons"]],
      body: report.redirects.map((hop, index) => [
        String(index + 1),
        pdfText(hop.url),
        hop.blocked ? "DIBLOKIR" : hop.statusCode ? `HTTP ${hop.statusCode}` : "Tidak merespons",
      ]),
      columnStyles: {
        0: { cellWidth: 12, halign: "center" },
        1: { cellWidth: "auto", font: "courier", fontSize: 7 },
        2: { cellWidth: 30, halign: "center" },
      },
    });
  }

  heading("Catatan & Batasan Pemeriksaan");
  drawParagraph(
    doc,
    y,
    "Hasil ini berdasarkan data sumber pada waktu pemeriksaan dan bukan jaminan keamanan. Sumber berstatus tidak aktif atau gagal tidak ikut menentukan hasil.",
  );

  stampCleanFooters(doc, evidenceId);
  return { doc, fileName: `GUARDIANS-Laporan-QR-${urlSha256.slice(0, 12)}.pdf` };
}

export async function downloadQrOfficialPdf(report: QrLinkReport): Promise<void> {
  const { doc, fileName } = await buildQrOfficialPdf(report);
  doc.save(fileName);
}

const SEVERITY_PDF: Record<"low" | "medium" | "high" | "critical", { label: string; color: [number, number, number] }> = {
  low: { label: "Rendah", color: [148, 163, 184] },
  medium: { label: "Sedang", color: [217, 119, 6] },
  high: { label: "Tinggi", color: [234, 88, 12] },
  critical: { label: "Kritis", color: [190, 18, 60] },
};

/** Stacked bars of checks per day, drawn as vector shapes so the PDF stays small and sharp when printed. */
function drawDailyBars(doc: jsPDF, y: number, daily: CommandStats["daily"]): number {
  const height = 46;
  let top = ensureSpace(doc, y, height + 16);
  const left = MARGIN_X + 10;
  const width = CONTENT_W - 10;
  const peak = Math.max(1, ...daily.map((entry) => entry.total));
  const slot = width / Math.max(1, daily.length);
  const barW = Math.min(9, slot * 0.6);

  doc.setDrawColor(...RULE_LINE);
  doc.setLineWidth(0.2);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...INK_MUTED);
  for (const fraction of [0, 0.5, 1]) {
    const lineY = top + height - height * fraction;
    doc.line(left, lineY, left + width, lineY);
    doc.text(String(Math.round(peak * fraction)), left - 2, lineY + 1, { align: "right" });
  }

  daily.forEach((entry, index) => {
    const x = left + slot * index + (slot - barW) / 2;
    let cursor = top + height;
    for (const key of ["low", "medium", "high", "critical"] as const) {
      const segment = (entry[key] / peak) * height;
      if (segment <= 0) continue;
      doc.setFillColor(...SEVERITY_PDF[key].color);
      doc.rect(x, cursor - segment, barW, segment, "F");
      cursor -= segment;
    }
    // Label every bar when they fit, otherwise every few so dates never overlap.
    const every = Math.ceil(daily.length / 10);
    if (index % every === 0 || index === daily.length - 1) {
      const date = new Date(`${entry.date}T00:00:00Z`);
      doc.text(date.toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" }), x + barW / 2, top + height + 4, { align: "center" });
    }
  });

  top += height + 9;
  let legendX = left;
  for (const key of ["low", "medium", "high", "critical"] as const) {
    doc.setFillColor(...SEVERITY_PDF[key].color);
    doc.rect(legendX, top - 2.3, 3, 3, "F");
    doc.setTextColor(...INK_BODY);
    doc.text(SEVERITY_PDF[key].label, legendX + 4.5, top);
    legendX += 22;
  }
  return top + 6;
}

export interface SummaryPdfInput {
  stats: CommandStats;
  summary: PlainSummary;
  briefing: { briefing: CommandBriefing; modelName: string; generatedAt: string } | null;
}

export async function buildSummaryOfficialPdf({ stats, summary, briefing }: SummaryPdfInput): Promise<{ doc: jsPDF; fileName: string }> {
  const { JsPDF, autoTable } = await loadPdfModules();
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" }) as JsPdfWithAutoTable;
  const day = stats.range.to.slice(0, 10).replace(/-/g, "");
  const documentId = `RKS-${day}-${stats.range.days}H`;
  const level = LEVEL_LABEL[summary.level];

  let y = drawDocumentHeader(doc, {
    kicker: "GUARDIANS SOC - Laporan Ringkasan Keamanan untuk Pimpinan",
    title: "Laporan Ringkasan Keamanan",
    subtitle: `Status: ${level.toUpperCase()} | Periode ${stats.range.days} hari terakhir`,
    documentId,
    generatedAt: formatDateId(new Date()),
  });

  let section = 0;
  const heading = (title: string) => {
    section += 1;
    y = drawSectionTitle(doc, y, String(section), title);
  };
  const table = (options: Record<string, unknown>) => {
    autoTable(doc, { ...baseTableOptions(y), ...options });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  };
  const statusColor = summary.level === "bahaya" ? STATUS_FAIL : summary.level === "waspada" ? STATUS_WARN : STATUS_PASS;

  heading("Status Keamanan Saat Ini");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...statusColor);
  doc.text(`Status: ${level}`, MARGIN_X, y);
  y += 5.5;
  y = drawParagraph(doc, y, summary.headline, { bold: true, fontSize: 9 });
  y = drawParagraph(doc, y, summary.detail);
  if (summary.comparison) y = drawParagraph(doc, y, summary.comparison);

  heading("Analisis AI");
  if (briefing) {
    y = drawParagraph(doc, y, briefing.briefing.ringkasan);
    if (briefing.briefing.pola) y = drawParagraph(doc, y, `Yang perlu diperhatikan: ${briefing.briefing.pola}`);
    y = drawParagraph(doc, y, "Saran langkah:", { bold: true, fontSize: 8.3 });
    briefing.briefing.saran.forEach((item, index) => {
      y = drawParagraph(doc, y, `${index + 1}. ${item}`, { fontSize: 8.1, indentMm: 3 });
    });
    y = drawParagraph(doc, y, `Ditulis oleh AI (${briefing.modelName}) pada ${formatDateId(briefing.generatedAt)}. AI bisa keliru; angka pastinya ada di tabel laporan ini.`, { fontSize: 7.4 });
  } else {
    y = drawParagraph(doc, y, "Analisis AI tidak tersedia saat laporan dibuat. Bagian lain laporan ini dihitung langsung dari data.");
  }

  heading("Angka Utama");
  const before = (value: number | undefined) => (value === undefined ? "Tidak tersedia" : value.toLocaleString("id-ID"));
  table({
    head: [["Ukuran", `${stats.range.days} hari terakhir`, `${stats.range.days} hari sebelumnya`]],
    body: [
      ["Tautan, berkas, dan perangkat diperiksa", stats.totals.scans.toLocaleString("id-ID"), before(stats.previous?.scans)],
      ["Berbahaya (tingkat tinggi atau kritis)", stats.totals.dangerous.toLocaleString("id-ID"), before(stats.previous?.dangerous)],
      ["Kasus terbuka saat ini", stats.totals.activeCases.toLocaleString("id-ID"), "-"],
      ["Kasus kritis terbuka saat ini", stats.totals.criticalCases.toLocaleString("id-ID"), "-"],
    ],
    columnStyles: { 0: { cellWidth: 82, fontStyle: "bold" }, 1: { halign: "center" }, 2: { halign: "center" } },
  });

  heading("Pemeriksaan per Hari");
  if (stats.totals.scans > 0) {
    y = drawDailyBars(doc, y, stats.daily);
    if (summary.busiestDay) y = drawParagraph(doc, y, summary.busiestDay);
  } else {
    y = drawParagraph(doc, y, "Belum ada pemeriksaan pada periode ini.");
  }

  const usedModules = stats.modules.filter((entry) => entry.count > 0);
  if (usedModules.length > 0) {
    heading("Alat Pemeriksa yang Dipakai");
    table({
      head: [["Alat pemeriksa", "Pemeriksaan", "Berbahaya"]],
      body: usedModules.map((entry) => [SCAN_MODULE_LABEL[entry.module], String(entry.count), String(entry.dangerous)]),
      columnStyles: { 0: { cellWidth: 82, fontStyle: "bold" }, 1: { halign: "center" }, 2: { halign: "center" } },
    });
  }

  if (stats.totals.scans > 0) {
    heading("Hasil Pemeriksaan");
    table({
      head: [["Kesimpulan", "Jumlah"]],
      body: [
        ["Aman", String(stats.verdicts.benign)],
        ["Mencurigakan", String(stats.verdicts.suspicious)],
        ["Dipastikan jahat", String(stats.verdicts.malicious)],
        ["Belum bisa dipastikan", String(stats.verdicts.unknown)],
      ],
      columnStyles: { 0: { cellWidth: 82, fontStyle: "bold" }, 1: { halign: "center" } },
    });
  }

  heading("Catatan & Batasan");
  y = drawParagraph(
    doc,
    y,
    "Laporan ini merangkum hasil pemeriksaan otomatis GUARDIANS pada periode di atas dan bukan jaminan bebas ancaman. Rincian tiap kasus tersedia di halaman Kasus pada aplikasi.",
  );
  if (stats.truncated) drawParagraph(doc, y, "Jumlah pemeriksaan pada periode ini melebihi batas hitung, sehingga angka sebenarnya bisa lebih besar.");

  stampCleanFooters(doc, documentId);
  return { doc, fileName: `GUARDIANS-Ringkasan-Keamanan-${day}-${stats.range.days}hari.pdf` };
}

export async function downloadSummaryOfficialPdf(input: SummaryPdfInput): Promise<void> {
  const { doc, fileName } = await buildSummaryOfficialPdf(input);
  doc.save(fileName);
}

const PHISHING_SCORE_CATEGORY_LABELS: Record<PhishingScoreFactor["category"], string> = {
  sender: "PENGIRIM",
  header: "HEADER AUTH",
  content: "KONTEN",
  domain: "DOMAIN",
  url: "URL",
  threat_intel: "THREAT INTEL",
};

function computeShortRefHex(seed: string): string {
  // Dual FNV-1a 32-bit hash keeps reference IDs deterministic in both browser and Node runtimes.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${part1}${part2}`.slice(0, 12).toUpperCase();
}

function truncatePdfTitle(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(4, maxLength - 3))}...`;
}

export async function buildPhishingOfficialPdf(params: {
  analysis: OsintPhishingResult;
  externalIntel?: OsintExternalIntel | null;
  aiSummary: AiScanSummary | null;
}): Promise<{ doc: jsPDF; fileName: string }> {
  const { analysis, externalIntel = null, aiSummary } = params;
  const { JsPDF, autoTable } = await loadPdfModules();
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" }) as JsPdfWithAutoTable;

  const email = analysis.emailAssessment;
  const displayTarget =
    email?.fromAddress ||
    analysis.etldPlusOne ||
    analysis.normalizedDomain ||
    analysis.target.replace(/^https?:\/\//i, "");
  const refSeed = `${analysis.target}|${email?.fromAddress ?? ""}|${email?.subject ?? ""}|${analysis.verdict}|${analysis.riskScore}`;
  const evidenceId = `EVD-PHISH-${computeShortRefHex(refSeed)}`;
  const generatedAt = formatDateId(new Date());

  let y = drawDocumentHeader(doc, {
    kicker: "GUARDIANS SOC - Laporan Teknis Deteksi Phising & Forensik Email",
    title: `Laporan Analisis Phising: ${truncatePdfTitle(displayTarget, 36)}`,
    subtitle: `Verdict: ${analysis.verdict.toUpperCase()} | Skor Risiko: ${analysis.riskScore}/100 | Analisis Phising & Forensik Email`,
    documentId: evidenceId,
    generatedAt,
  });

  // 1. Rincian Identitas Target & Autentikasi Email
  y = drawSectionTitle(doc, y, "1", "Rincian Identitas Target & Autentikasi Email");
  const domainLabelParts: string[] = [
    pdfText(analysis.etldPlusOne ?? analysis.normalizedDomain),
  ];
  if (analysis.subdomain) {
    domainLabelParts.push(`Subdomain: ${pdfText(analysis.subdomain)}`);
  }
  if (email?.isFreeWebmail) {
    domainLabelParts.push("Webmail Publik (bukan domain korporat)");
  }

  const identityRows: Array<[string, string]> = [
    ["Target Pemeriksaan", pdfText(analysis.target)],
    ["Verdict & Skor Risiko", `${analysis.verdict.toUpperCase()} (${analysis.riskScore} / 100)`],
    ["Domain Utama (eTLD+1)", domainLabelParts.join(" | ")],
  ];

  if (analysis.blockedBySsrfGuard) {
    identityRows.push([
      "Status SSRF Guard",
      `DIBLOKIR (${pdfText(analysis.blockReason, "Target mengarah ke jaringan internal/privat")})`,
    ]);
  }

  if (email) {
    identityRows.push([
      "Pengirim (From)",
      `${pdfText(email.fromAddress, "Tidak tersedia")}${
        email.displayName ? ` | Display Name: ${pdfText(email.displayName)}` : ""
      }`,
    ]);
    if (email.subject) {
      identityRows.push(["Subjek Email", pdfText(email.subject)]);
    }

    const replyParts: string[] = [];
    if (email.replyToAddress) replyParts.push(`Reply-To: ${email.replyToAddress}`);
    if (email.returnPathAddress) replyParts.push(`Return-Path: ${email.returnPathAddress}`);
    if (email.replyToMismatch || email.returnPathMismatch) {
      replyParts.push("[DOMAIN TIDAK COCOK]");
    }
    identityRows.push([
      "Reply-To / Return-Path",
      replyParts.length > 0 ? pdfText(replyParts.join(" | ")) : "Sama dengan pengirim / Tidak diisi",
    ]);

    const authFlags: string[] = [];
    if (email.freemailImpersonation) authFlags.push("BEC / Freemail Impersonation");
    if (email.displayNameSpoofing) authFlags.push("Display Name Spoofing");
    if (email.disposableEmailDetected) authFlags.push("Disposable Email");
    if (email.authFailures.length > 0) {
      authFlags.push(...email.authFailures.map((f) => f.toUpperCase()));
    }
    identityRows.push([
      "Sinyal Identitas & Auth",
      authFlags.length > 0 ? pdfText(authFlags.join(" | ")) : "Tidak ada anomali header terdeteksi",
    ]);

    identityRows.push([
      "Konfigurasi DNS Email",
      email.isFreeWebmail
        ? "Webmail Publik (SPF/DMARC mengikuti penyedia webmail)"
        : email.domainEmailAuth
          ? `SPF: ${email.domainEmailAuth.hasSpf ? "ADA" : "TIDAK"} | DMARC: ${email.domainEmailAuth.hasDmarc ? "ADA" : "TIDAK"} | MX: ${email.domainEmailAuth.hasMx ? "ADA" : "TIDAK"}`
          : "DNS tidak merespons / tidak diperiksa",
    ]);

    identityRows.push([
      "Tautan & Lampiran",
      `Tautan terekstrak: ${email.extractedUrlCount} | Hash lampiran: ${email.attachmentHashCount}`,
    ]);
  }

  identityRows.push([
    "Deteksi Typosquatting",
    analysis.typosquatting.isSuspected
      ? pdfText(
          `TERDETEKSI (Mirip: ${analysis.typosquatting.matchedBrand ?? "-"}${
            analysis.typosquatting.editDistance !== null
              ? `, Edit Distance: ${analysis.typosquatting.editDistance}`
              : ""
          }${
            analysis.typosquatting.signals.length > 0
              ? ` | Sinyal: ${analysis.typosquatting.signals.join(", ")}`
              : ""
          })`,
        )
      : "Tidak terdeteksi",
  ]);

  autoTable(doc, {
    ...baseTableOptions(y),
    head: [["Atribut Pemeriksaan", "Nilai Rincian"]],
    body: identityRows,
    columnStyles: {
      0: { cellWidth: 52, fontStyle: "bold" },
      1: { cellWidth: "auto" },
    },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 6;

  // 2. Rincian Analisis AI SOC & Rekomendasi Aksi
  y = drawSectionTitle(doc, y, "2", "Rincian Analisis AI SOC & Rekomendasi Aksi");
  y = drawParagraph(
    doc,
    y,
    aiSummary?.summary ??
      `Target ${analysis.target} menghasilkan verdict ${analysis.verdict.toUpperCase()} dengan skor risiko ${analysis.riskScore}/100 berdasarkan pemeriksaan indikator phising, domain, dan autentikasi email.`,
  );
  if (aiSummary && aiSummary.recommendedActions.length > 0) {
    y = drawParagraph(doc, y, "Tindakan yang Direkomendasikan:", { bold: true, fontSize: 8.3 });
    aiSummary.recommendedActions.forEach((act, idx) => {
      y = drawParagraph(doc, y, `${idx + 1}. ${act}`, { fontSize: 8.1, indentMm: 3 });
    });
  }

  // 3. Rincian Intelijen Ancaman Eksternal & Infrastruktur Domain
  y = drawSectionTitle(doc, y, "3", "Rincian Intelijen Ancaman Eksternal & Infrastruktur Domain");
  const vtStatus = !externalIntel || !externalIntel.virusTotal.queried
    ? "TIDAK DIPERIKSA"
    : externalIntel.virusTotal.found
      ? externalIntel.virusTotal.malicious > 0
        ? "TERDETEKSI"
        : "AMAN"
      : externalIntel.virusTotal.error
        ? "PERLU CEK"
        : "TIDAK TERINDEKS";

  const vtDetail = !externalIntel
    ? "API eksternal tidak dikonsultasikan pada pemeriksaan ini."
    : !externalIntel.virusTotal.queried
      ? pdfText(
          externalIntel.sourcesSkipped.find((s) => s.toLowerCase().includes("virustotal")) ??
            "VIRUSTOTAL_API_KEY belum dikonfigurasi.",
        )
      : externalIntel.virusTotal.found
        ? `Malicious: ${externalIntel.virusTotal.malicious} | Suspicious: ${externalIntel.virusTotal.suspicious} | Harmless: ${externalIntel.virusTotal.harmless}`
        : pdfText(externalIntel.virusTotal.error ?? "Domain/IP belum tercatat pada VirusTotal.");

  const urlhausStatus = !externalIntel || !externalIntel.urlhaus.queried
    ? "TIDAK DIPERIKSA"
    : externalIntel.urlhaus.found
      ? "TERDETEKSI"
      : externalIntel.urlhaus.error
        ? "PERLU CEK"
        : "BERSIH";

  const urlhausDetail = !externalIntel
    ? "API eksternal tidak dikonsultasikan pada pemeriksaan ini."
    : externalIntel.urlhaus.found
      ? `Ancaman: ${externalIntel.urlhaus.threat ?? "-"} | Status URL: ${externalIntel.urlhaus.urlStatus ?? "-"} | Tags: ${externalIntel.urlhaus.tags.join(", ") || "-"}`
      : pdfText(externalIntel.urlhaus.error ?? "Tidak tercatat pada database URLhaus.");

  const infraParts: string[] = [];
  if (analysis.dns.a.length > 0) {
    infraParts.push(`A: ${analysis.dns.a.slice(0, 4).join(", ")}`);
  }
  if (analysis.dns.mx.length > 0) {
    infraParts.push(
      `MX: ${analysis.dns.mx
        .slice(0, 3)
        .map((m) => `${m.exchange} (prio ${m.priority})`)
        .join(", ")}`,
    );
  }
  if (analysis.rdap?.registrar) {
    infraParts.push(`Registrar: ${analysis.rdap.registrar}`);
  }
  if (analysis.rdap?.registrationDate) {
    infraParts.push(`Terdaftar: ${analysis.rdap.registrationDate}`);
  }

  autoTable(doc, {
    ...baseTableOptions(y),
    head: [["Sumber Intelijen", "Status", "Rincian Temuan"]],
    body: [
      ["VirusTotal (Domain/IP)", vtStatus, vtDetail],
      ["URLhaus (abuse.ch)", urlhausStatus, urlhausDetail],
      [
        "DNS & RDAP Domain",
        infraParts.length > 0 ? "TERCATAT" : "TIDAK TERSEDIA",
        infraParts.length > 0
          ? pdfText(infraParts.join(" | "))
          : "Data DNS/RDAP tidak tersedia pada pemeriksaan ini.",
      ],
    ],
    columnStyles: {
      0: { cellWidth: 42, fontStyle: "bold" },
      1: { cellWidth: 28, fontStyle: "bold", halign: "center" },
      2: { cellWidth: "auto" },
    },
    didParseCell: (data: {
      section: string;
      column: { index: number };
      cell: { text: string[]; styles: { textColor?: [number, number, number] } };
    }) => {
      if (data.section === "body" && data.column.index === 1) {
        const col = getStatusColor(data.cell.text.join(" "));
        if (col) data.cell.styles.textColor = col;
      }
    },
  });
  y = (doc.lastAutoTable?.finalY ?? y) + 6;

  let secNum = 4;

  // Rincian Bobot Skor Risiko
  const scoreBreakdown = analysis.scoreBreakdown ?? [];
  if (scoreBreakdown.length > 0) {
    y = drawSectionTitle(
      doc,
      y,
      String(secNum),
      `Rincian Bobot Skor Risiko (${analysis.riskScore}/100)`,
    );
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["Kategori", "Faktor Indikator Terpicu", "Bobot"]],
      body: scoreBreakdown.map((factor) => [
        PHISHING_SCORE_CATEGORY_LABELS[factor.category] ?? factor.category.toUpperCase(),
        pdfText(factor.label),
        `+${factor.points}`,
      ]),
      columnStyles: {
        0: { cellWidth: 32, fontStyle: "bold" },
        1: { cellWidth: "auto" },
        2: { cellWidth: 20, font: "courier", fontStyle: "bold", halign: "center" },
      },
      didParseCell: (data: {
        section: string;
        column: { index: number };
        cell: { styles: { textColor?: [number, number, number] } };
      }) => {
        if (data.section === "body" && data.column.index === 2) {
          data.cell.styles.textColor = STATUS_FAIL;
        }
      },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // Temuan Indikator Phising & Tautan Terekstrak
  const findingRows: Array<[string, string]> = [
    ...analysis.warnings.map((w): [string, string] => ["Indikator Phising", pdfText(w)]),
    ...(email?.extractedUrls ?? []).map((u): [string, string] => ["Tautan dalam Email", pdfText(u)]),
  ];
  if (findingRows.length > 0) {
    y = drawSectionTitle(
      doc,
      y,
      String(secNum),
      `Rincian Indikator Phising & Tautan Terekstrak (${findingRows.length} Temuan)`,
    );
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["Kategori", "Detail Temuan"]],
      body: findingRows,
      columnStyles: { 0: { cellWidth: 38, fontStyle: "bold" }, 1: { cellWidth: "auto" } },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // Pemetaan MITRE ATT&CK
  const mitreTechniques = analysis.mitreTechniques ?? [];
  if (mitreTechniques.length > 0) {
    y = drawSectionTitle(
      doc,
      y,
      String(secNum),
      `Rincian Pemetaan MITRE ATT&CK (${mitreTechniques.length} Teknik)`,
    );
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["ID Teknik", "Taktik", "Nama Teknik", "Alasan Deteksi"]],
      body: mitreTechniques.map((m) => [
        pdfText(m.techniqueId),
        pdfText(m.tactic),
        pdfText(m.name),
        pdfText(m.reason),
      ]),
      columnStyles: {
        0: { cellWidth: 22, font: "courier", fontStyle: "bold" },
        1: { cellWidth: 28 },
        2: { cellWidth: 40, fontStyle: "bold" },
        3: { cellWidth: "auto" },
      },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // IOC Defanged
  const defangedIocs = analysis.defangedIocs ?? [];
  if (defangedIocs.length > 0) {
    y = drawSectionTitle(
      doc,
      y,
      String(secNum),
      `Rincian IOC Defanged (${defangedIocs.length} Indikator)`,
    );
    secNum += 1;
    autoTable(doc, {
      ...baseTableOptions(y),
      head: [["No", "Indikator IOC (Format Aman / Defanged)"]],
      body: defangedIocs.map((ioc, idx) => [String(idx + 1), pdfText(ioc)]),
      columnStyles: {
        0: { cellWidth: 14, halign: "center", fontStyle: "bold" },
        1: { cellWidth: "auto", font: "courier", fontSize: 7.4 },
      },
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 6;
  }

  // Lampiran Aturan Blokir Email Gateway & SIEM KQL
  if (analysis.defenseRules) {
    y = drawSectionTitle(
      doc,
      y,
      String(secNum),
      "Lampiran Aturan Blokir Email Gateway & SIEM KQL",
    );
    y = drawCodeBlock(
      doc,
      y,
      "Aturan Blokir Email Gateway (terapkan setelah verifikasi SOC):",
      analysis.defenseRules.emailGatewayRule,
    );
    drawCodeBlock(
      doc,
      y,
      "Kueri SIEM / EDR KQL Hunting:",
      analysis.defenseRules.siemKqlQuery,
    );
  }

  stampCleanFooters(doc, evidenceId);
  const safeSlug =
    displayTarget
      .replace(/[^a-zA-Z0-9.-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "target";
  return { doc, fileName: `GUARDIANS-Laporan-Phising-${safeSlug}.pdf` };
}

export async function downloadPhishingOfficialPdf(params: {
  analysis: OsintPhishingResult;
  externalIntel?: OsintExternalIntel | null;
  aiSummary: AiScanSummary | null;
}): Promise<void> {
  const { doc, fileName } = await buildPhishingOfficialPdf(params);
  doc.save(fileName);
}
