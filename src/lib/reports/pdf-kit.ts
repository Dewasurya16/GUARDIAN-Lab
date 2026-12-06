import type { jsPDF } from "jspdf";

/** Shared frame of every GUARDIANS official PDF: letterhead, numbered sections, tables and footers. */
export const PAGE_W = 210;
export const PAGE_H = 297;
export const MARGIN_X = 16;
export const CONTENT_W = PAGE_W - MARGIN_X * 2;
export const FOOTER_SAFE_Y = PAGE_H - 18;

// Clean editorial palette aligned with DESIGN.md (Deep Forest + Muted Terracotta + crisp slate neutrals)
export const INK_PRIMARY: [number, number, number] = [22, 24, 23];
export const INK_BODY: [number, number, number] = [44, 51, 48];
export const INK_MUTED: [number, number, number] = [95, 102, 98];
export const RULE_LINE: [number, number, number] = [214, 220, 216];
export const ROW_ALT: [number, number, number] = [248, 250, 248];
export const HEADER_BG: [number, number, number] = [240, 244, 241];
export const BRAND_FOREST: [number, number, number] = [30, 70, 53];
export const BRAND_TERRACOTTA: [number, number, number] = [178, 79, 63];
export const ACCENT_BLUE: [number, number, number] = BRAND_FOREST;
export const STATUS_PASS: [number, number, number] = [21, 128, 61];
export const STATUS_WARN: [number, number, number] = [180, 83, 9];
export const STATUS_FAIL: [number, number, number] = [190, 18, 60];

// Exact 64x64 Monolith G-Shield vector deltas from public/brand/guardians-mark-light.svg
const LOGO_BODY_DELTAS: Array<[number, number]> = [
  [33, 0],
  [-8.5, 9],
  [-15.5, 0],
  [0, 23.5],
  [11, 8.25],
  [11, -8.25],
  [0, -1],
  [-12, 0],
  [0, -8],
  [21, 0],
  [0, 13.5],
  [-20, 15],
  [-20, -15],
];
const LOGO_PRISM_DELTAS: Array<[number, number]> = [
  [0, 18.5],
  [-18.5, 0],
];

/** Draws the official GUARDIANS Monolith G-Shield mark as crisp scalable PDF vector paths. */
export function drawGuardiansLogoMark(
  doc: jsPDF,
  x: number,
  y: number,
  sizeMm: number,
  color: [number, number, number] = BRAND_FOREST,
): void {
  const scale = sizeMm / 64;
  doc.setFillColor(...color);
  doc.lines(LOGO_BODY_DELTAS, x + 12 * scale, y + 6 * scale, [scale, scale], "F", true);
  doc.lines(LOGO_PRISM_DELTAS, x + 52 * scale, y + 6 * scale, [scale, scale], "F", true);
}

export type AutoTableFn = (doc: jsPDF, options: Record<string, unknown>) => void;

export interface JsPdfWithAutoTable extends jsPDF {
  lastAutoTable?: { finalY?: number };
}

export function pdfText(value: string | null | undefined, fallback = "-"): string {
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

export function formatDateId(isoOrDate?: string | Date | null): string {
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

export async function loadPdfModules(): Promise<{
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

export function ensureSpace(doc: jsPDF, currentY: number, neededMm: number): number {
  if (currentY + neededMm > FOOTER_SAFE_Y) {
    doc.addPage();
    return 18;
  }
  return currentY;
}

/**
 * Formal Indonesian institutional letterhead (Kop Laporan) with the official GUARDIANS
 * Monolith G-Shield vector mark and classic double-line separator.
 */
export function drawDocumentHeader(
  doc: jsPDF,
  params: {
    kicker: string;
    title: string;
    subtitle: string;
    documentId: string;
    generatedAt: string;
  },
): number {
  // Architectural emblem frame + official GUARDIANS vector mark on the left (16mm..35mm)
  doc.setFillColor(245, 246, 244);
  doc.setDrawColor(...RULE_LINE);
  doc.setLineWidth(0.28);
  doc.roundedRect(MARGIN_X, 11.4, 19, 19, 1.8, 1.8, "FD");
  drawGuardiansLogoMark(doc, MARGIN_X + 1.9, 13.3, 15.2, BRAND_FOREST);

  // Institutional Kop Text Block (centered across remaining header width)
  const kopCenterX = MARGIN_X + 22 + (CONTENT_W - 22) / 2;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...BRAND_FOREST);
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

  // Official Double-Line Kop Separator (thick Deep Forest top + crisp Terracotta bottom)
  doc.setDrawColor(...BRAND_FOREST);
  doc.setLineWidth(0.85);
  doc.line(MARGIN_X, 32.8, PAGE_W - MARGIN_X, 32.8);
  doc.setDrawColor(...BRAND_TERRACOTTA);
  doc.setLineWidth(0.32);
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

export function drawSectionTitle(doc: jsPDF, y: number, num: string, title: string): number {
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

export function drawParagraph(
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

export function drawCodeBlock(doc: jsPDF, y: number, title: string, code: string): number {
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

export function getStatusColor(text: string): [number, number, number] | null {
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

export function baseTableOptions(startY: number) {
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

export function stampCleanFooters(doc: jsPDF, documentId: string): void {
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...RULE_LINE);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X, PAGE_H - 13, PAGE_W - MARGIN_X, PAGE_H - 13);

    drawGuardiansLogoMark(doc, MARGIN_X, PAGE_H - 11.4, 3.8, BRAND_FOREST);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...INK_MUTED);
    doc.text(
      `GUARDIANS Technical Audit & Forensics Report | Ref: ${pdfText(documentId)}`,
      MARGIN_X + 5.0,
      PAGE_H - 8.5,
    );
    doc.text(`Halaman ${page} dari ${totalPages}`, PAGE_W - MARGIN_X, PAGE_H - 8.5, {
      align: "right",
    });
  }
}

export function computeShortRefHex(seed: string): string {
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

/** autoTable hook that colours one body column by its text (status words, severities, verdicts). */
export function colorColumn(
  column: number,
  colorOf: (text: string) => [number, number, number] | null = getStatusColor,
) {
  return (data: {
    section: string;
    column: { index: number };
    cell: { text: string[]; styles: { textColor?: [number, number, number] } };
  }) => {
    if (data.section !== "body" || data.column.index !== column) return;
    const color = colorOf(data.cell.text.join(" "));
    if (color) data.cell.styles.textColor = color;
  };
}

/** A file-name-safe slug: letters, digits, dots and dashes only. */
export function fileSlug(value: string, max = 48): string {
  return value.replace(/^https?:\/\//i, "").replace(/[^A-Za-z0-9.@_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max) || "laporan";
}

/** "20261206" from an ISO timestamp (or today), for reference numbers and file names. */
export function compactDate(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  return (Number.isNaN(date.getTime()) ? new Date() : date).toISOString().slice(0, 10).replace(/-/g, "");
}

export interface OfficialPdfWriter {
  doc: JsPdfWithAutoTable;
  heading(title: string): void;
  table(options: Record<string, unknown>): void;
  paragraph(text: string, options?: { bold?: boolean; fontSize?: number; indentMm?: number }): void;
}

/** Opens an A4 document with the letterhead and returns a cursor-tracking writer for the body. */
export async function startOfficialPdf(params: { kicker: string; title: string; subtitle: string; documentId: string; generatedAt: string }): Promise<OfficialPdfWriter> {
  const { JsPDF, autoTable } = await loadPdfModules();
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" }) as JsPdfWithAutoTable;
  let y = drawDocumentHeader(doc, params);
  let section = 0;
  return {
    doc,
    heading(title) {
      section += 1;
      y = drawSectionTitle(doc, y, String(section), title);
    },
    table(options) {
      autoTable(doc, { ...baseTableOptions(y), ...options });
      y = (doc.lastAutoTable?.finalY ?? y) + 6;
    },
    paragraph(text, options) {
      y = drawParagraph(doc, y, text, options);
    },
  };
}
