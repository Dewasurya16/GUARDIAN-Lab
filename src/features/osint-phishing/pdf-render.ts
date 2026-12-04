import type { jsPDF } from "jspdf";
import type { PdfReport } from "@/features/osint-phishing/pdf-report";

const MARGIN = 16;
const VERDICT_COLORS: Record<PdfReport["verdict"], [number, number, number]> = {
  malicious: [159, 18, 57],
  suspicious: [146, 64, 14],
  benign: [6, 95, 70],
  unknown: [51, 65, 85],
};

/** The jsPDF constructor is injected so the browser can load the library only on demand. */
export function renderPhishingPdf(report: PdfReport, PdfDocument: typeof jsPDF): jsPDF {
  const doc = new PdfDocument({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN * 2;
  let y = MARGIN;

  function write(
    text: string,
    options: { size: number; font?: "helvetica" | "courier"; bold?: boolean; indent?: number },
  ) {
    const { size, font = "helvetica", bold = false, indent = 0 } = options;
    doc.setFont(font, bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lineHeight = size * 0.48;
    const wrapped = doc.splitTextToSize(text || " ", contentWidth - indent) as string[];
    for (const line of wrapped) {
      if (y + lineHeight > pageHeight - MARGIN - 6) {
        doc.addPage();
        y = MARGIN;
      }
      doc.text(line, MARGIN + indent, y, { baseline: "top" });
      y += lineHeight;
    }
  }

  doc.setTextColor(15, 23, 42);
  write(report.title, { size: 15, bold: true });
  y += 1;
  write(report.generatedAtLabel, { size: 9 });
  y += 4;

  doc.setFillColor(...VERDICT_COLORS[report.verdict]);
  doc.rect(MARGIN, y, contentWidth, 14, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(report.verdictLabel, MARGIN + 4, y + 7, { baseline: "middle" });
  doc.text(`Skor Risiko: ${report.riskScore}/100`, pageWidth - MARGIN - 4, y + 7, {
    align: "right",
    baseline: "middle",
  });
  y += 19;
  doc.setTextColor(15, 23, 42);

  for (const section of report.sections) {
    // Keeps a heading from being stranded at the bottom of a page.
    if (y > pageHeight - MARGIN - 24) {
      doc.addPage();
      y = MARGIN;
    }
    write(section.heading, { size: 11, bold: true });
    doc.setDrawColor(203, 213, 225);
    doc.line(MARGIN, y + 0.5, pageWidth - MARGIN, y + 0.5);
    y += 2.5;
    for (const line of section.lines) {
      write(line, section.monospace ? { size: 8, font: "courier", indent: 2 } : { size: 9.5 });
      y += 0.6;
    }
    y += 4;
  }

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text("GUARDIANS SOC - berisi indikator ancaman, bagikan secara terbatas.", MARGIN, pageHeight - 8);
    doc.text(`Halaman ${page} dari ${totalPages}`, pageWidth - MARGIN, pageHeight - 8, {
      align: "right",
    });
  }

  return doc;
}
