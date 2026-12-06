import type { jsPDF } from "jspdf";
import { buildBreachReportView } from "@/features/data-breach/report-view";
import { DATA_TYPE_LABEL, SEVERITY_LABEL, type BreachReport, type Severity } from "@/features/data-breach/types";
import {
  STATUS_FAIL,
  STATUS_PASS,
  STATUS_WARN,
  colorColumn,
  fileSlug,
  pdfText,
  stampCleanFooters,
  startOfficialPdf,
} from "./pdf-kit";

type Rgb = [number, number, number];

const SEVERITY_COLOR: Record<string, Rgb> = {
  [SEVERITY_LABEL.kritis.toUpperCase()]: STATUS_FAIL,
  [SEVERITY_LABEL.tinggi.toUpperCase()]: STATUS_FAIL,
  [SEVERITY_LABEL.sedang.toUpperCase()]: STATUS_WARN,
};
const severityText = (severity: Severity) => SEVERITY_LABEL[severity].toUpperCase();
const severityColor = (text: string): Rgb | null => SEVERITY_COLOR[text] ?? null;

/**
 * The official PDF for a Data Breach search. It is drawn from the same view model as the printable page
 * (buildBreachReportView), which only ever holds masked passwords and phone numbers.
 */
export async function buildDataBreachOfficialPdf(report: BreachReport, analyst: string, now: Date = new Date()): Promise<{ doc: jsPDF; fileName: string }> {
  const view = buildBreachReportView(report, analyst, now);
  const { header } = view;
  const w = await startOfficialPdf({
    kicker: `GUARDIANS SOC - Laporan Kebocoran Data | ${header.classification}`,
    title: header.title,
    subtitle: `Domain ${header.domain}${header.demo ? " | DATA CONTOH (fiktif)" : ""} | Analis: ${header.analyst}`,
    documentId: header.number,
    generatedAt: header.printedAt,
  });

  w.heading("Ringkasan");
  w.paragraph(`${view.complete ? "" : "Belum lengkap: "}${view.conclusion}`, { bold: true, fontSize: 9 });
  w.table({
    head: [["Atribut", "Nilai"]],
    body: [
      ["Domain", pdfText(header.domain)],
      ["Waktu Pencarian", pdfText(header.searchedAt)],
      ["Analis", pdfText(header.analyst)],
      ...view.summary.map((item) => [`Akun ${item.label}`, `${item.count} akun`]),
    ],
    columnStyles: { 0: { cellWidth: 52, fontStyle: "bold" }, 1: { cellWidth: "auto" } },
  });

  w.heading("Rencana Tindakan");
  const groups = view.actionPlan.filter((group) => group.items.length > 0);
  if (groups.length === 0) w.paragraph("Tidak ada tindakan yang diperlukan.");
  for (const group of groups) {
    w.paragraph(group.group, { bold: true, fontSize: 8.6 });
    w.table({
      head: [["Selesai", "Tindakan", "PIC", "Tenggat"]],
      body: group.items.map((item) => ["[  ]", pdfText(item), "", ""]),
      columnStyles: { 0: { cellWidth: 16, halign: "center" }, 1: { cellWidth: "auto" }, 2: { cellWidth: 32 }, 3: { cellWidth: 26 } },
    });
  }

  w.heading("Daftar Temuan");
  if (view.aggregateOnly) {
    w.paragraph("Pencarian Lunar tidak menyediakan detail per akun.");
  } else if (view.findings.length === 0) {
    w.paragraph("Tidak ada akun terdampak.");
  } else {
    w.paragraph(`${view.findings.length + view.omitted} akun terdampak. Kata sandi dan nomor telepon disamarkan.`);
    w.table({
      head: [["Akun", "Bahaya", "Data Bocor", "Kata Sandi", "Sistem / Sumber", "Terakhir"]],
      body: view.findings.map((finding) => [
        pdfText([finding.account, finding.name, finding.phoneMasked].filter(Boolean).join("\n")),
        severityText(finding.severity),
        finding.dataTypes.map((type) => DATA_TYPE_LABEL[type]).join(", "),
        finding.password
          ? `${finding.password.masked}\n${finding.password.length} karakter${finding.password.sharedWith ? `, sama dengan ${finding.password.sharedWith} akun lain` : ""}`
          : finding.hashTypes.length
            ? `Hash ${finding.hashTypes.join(", ").toUpperCase()}`
            : "-",
        pdfText([...finding.systems, finding.sources.join(", ")].filter(Boolean).join("\n")),
        pdfText(finding.lastSeen),
      ]),
      styles: { font: "helvetica", fontSize: 7.2, cellPadding: 1.8, textColor: [30, 41, 59], lineColor: [203, 213, 225], lineWidth: 0.2, overflow: "linebreak" },
      columnStyles: { 0: { cellWidth: 54, fontStyle: "bold" }, 1: { cellWidth: 15, fontStyle: "bold" }, 2: { cellWidth: 26 }, 3: { cellWidth: 28 }, 5: { cellWidth: 18 } },
      didParseCell: colorColumn(1, severityColor),
    });
    if (view.omitted) w.paragraph(`${view.omitted} akun lainnya tidak dicetak; lihat halaman Data Breach di aplikasi.`);
  }

  w.heading("Sumber & Keterbatasan");
  w.table({
    head: [["Sumber", "Status", view.aggregateOnly ? "Kejadian" : "Catatan", "Keterangan"]],
    body: view.sources.map((source) => [pdfText(source.label), pdfText(source.status), source.records === null ? "-" : String(source.records), pdfText(source.message, "-")]),
    columnStyles: { 0: { cellWidth: 40, fontStyle: "bold" }, 1: { cellWidth: 30 }, 2: { cellWidth: 20, halign: "center" } },
    didParseCell: colorColumn(1, (text) => (/berhasil/i.test(text) ? STATUS_PASS : null)),
  });
  view.limits.forEach((limit, index) => w.paragraph(`${index + 1}. ${limit}`, { fontSize: 8.1, indentMm: 3 }));

  w.heading("Pengesahan");
  w.table({
    head: [["Disusun oleh", "Diperiksa oleh", "Disetujui oleh"]],
    body: [
      ["\n\n\n", "\n\n\n", "\n\n\n"],
      ...["Nama", "Jabatan", "Tanggal"].map((label) => [`${label}:`, `${label}:`, `${label}:`]),
    ],
    theme: "plain",
    styles: { font: "helvetica", fontSize: 8, cellPadding: 2.3, textColor: [30, 41, 59] },
    headStyles: { fontStyle: "bold", halign: "left" },
  });

  stampCleanFooters(w.doc, header.number);
  return { doc: w.doc, fileName: `GUARDIANS-Kebocoran-Data-${fileSlug(header.domain)}-${fileSlug(report.id, 24)}.pdf` };
}
