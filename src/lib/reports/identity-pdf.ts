import type { jsPDF } from "jspdf";
import { prepareIdentityReportForPrint, publicProfileRegions } from "@/features/identity-osint/print-data";
import { KIND_LABEL, STRENGTH_LABEL, buildIdentityProfile, type ProfileTally } from "@/features/identity-osint/profile";
import type { TrustAssessment } from "@/features/identity-osint/trust-score";
import type { IdentityAiReport, IdentityNode, IdentityReport, InstagramBotDetection } from "@/features/identity-osint/types";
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

const SOURCE_STATUS: Record<IdentityReport["sources"][number]["status"], string> = {
  ok: "Berhasil", empty: "Tidak ada hasil", limited: "Terbatas", unavailable: "Tidak tersedia", blocked: "Diblokir",
};
const FINDING_MARK: Record<"good" | "warning" | "critical" | "neutral", string> = { good: "[OK]", warning: "[!]", critical: "[X]", neutral: "[i]" };
const RELATION_LIMIT = 60;
const LABEL_COLUMN = { 0: { cellWidth: 52, fontStyle: "bold" }, 1: { cellWidth: "auto" } };

const sourceColor = (text: string): Rgb | null =>
  text === "Berhasil" ? STATUS_PASS : text === "Diblokir" ? STATUS_FAIL : text === "Terbatas" || text === "Tidak tersedia" ? STATUS_WARN : null;
const flagColor = (text: string): Rgb | null =>
  /terindikasi bot|tutup|kuat|dilaporkan/i.test(text) ? STATUS_FAIL : /risiko sedang|belum diklaim|lemah/i.test(text) ? STATUS_WARN : /tidak terindikasi|diklaim pemilik/i.test(text) ? STATUS_PASS : null;

function tallyText(items: ProfileTally[], empty: string, max = 4): string {
  if (items.length === 0) return empty;
  const shown = items.slice(0, max).map((item) => (item.count > 1 ? `${item.value} (${item.count}x)` : item.value)).join(", ");
  return items.length > max ? `${shown} +${items.length - max} lainnya` : shown;
}

function instagramStatus(d: InstagramBotDetection): string {
  const flagged = d.isLikelyBot === true || d.riskLevel === "high";
  return {
    not_found: "Akun tidak ditemukan oleh Apify",
    private: "Akun privat",
    error: "Apify gagal menilai akun",
    ok: flagged ? "Terindikasi bot" : d.riskLevel === "medium" ? "Risiko sedang" : d.botScore == null ? "Skor belum tersedia" : "Tidak terindikasi bot",
  }[d.status];
}

function writeAi(w: OfficialPdfWriter, ai: IdentityAiReport, nodes: IdentityNode[]): void {
  const labels = new Map(nodes.map((node) => [node.id, node.label]));
  w.paragraph(`${ai.message}${ai.model ? ` | Model: ${ai.model}` : ""}`, { fontSize: 7.8 });
  const profile = ai.profile;
  if (profile) {
    w.paragraph(profile.summary, { bold: true });
    w.paragraph(`Keyakinan ringkasan: ${profile.confidence === "low" ? "rendah" : "sedang"}. Bukan verifikasi identitas.`, { fontSize: 7.8 });
    profile.observations.forEach((item, index) => w.paragraph(`${index + 1}. ${item.text}`, { fontSize: 8.1, indentMm: 3 }));
    if (profile.reviews.length > 0) {
      const verdict = { profile_supported: "Profil publik didukung bukti", needs_review: "Perlu ditinjau", insufficient_evidence: "Belum cukup bukti" };
      w.table({
        head: [["Akun", "Tinjauan AI", "Rincian"]],
        body: profile.reviews.map((review) => [pdfText(labels.get(review.nodeId) ?? review.nodeId), verdict[review.verdict], pdfText(review.reason)]),
        columnStyles: { 0: { cellWidth: 40, fontStyle: "bold" }, 1: { cellWidth: 40 } },
      });
    }
    [...new Set(profile.limitations)].forEach((limit) => w.paragraph(`- ${limit}`, { fontSize: 7.8, indentMm: 3 }));
  }
  if (ai.evidence.length > 0) {
    w.table({
      head: [["Bukti", "Akun", "Observasi"]],
      body: ai.evidence.map((item) => [item.id, pdfText(labels.get(item.nodeId) ?? item.nodeId), pdfText(item.observation)]),
      columnStyles: { 0: { cellWidth: 16 }, 1: { cellWidth: 40, fontStyle: "bold" } },
    });
  }
}

/** The official PDF for an Identity OSINT profile, with the same content as the printable page. */
export async function buildIdentityOfficialPdf({ report: original, trust, analyst }: {
  report: IdentityReport;
  trust: TrustAssessment | null;
  analyst: string;
}): Promise<{ doc: jsPDF; fileName: string }> {
  const report = prepareIdentityReportForPrint(original);
  const profile = buildIdentityProfile({ ...report, trust: trust ?? undefined }, { includeRiskIndices: false });
  const regions = publicProfileRegions(original.nodes);
  const stats = profile.accountStats;
  const day = compactDate(profile.checkedAt);
  const documentId = `OSINT-${day}-${computeShortRefHex(`${profile.target}|${profile.checkedAt}`)}`;
  const score = trust?.score ?? null;
  const scoreText = score === null ? "Belum dapat dihitung" : `${score}/100`;

  const w = await startOfficialPdf({
    kicker: "GUARDIANS SOC - Laporan Profil Identitas OSINT | Rahasia, untuk analis",
    title: "Laporan Profil Identitas OSINT",
    subtitle: `Target: ${profile.target} (${KIND_LABEL[profile.kind]}) | Skor verifikasi: ${scoreText}`,
    documentId,
    generatedAt: formatDateId(new Date()),
  });

  w.heading("Ringkasan Profil");
  w.paragraph(profile.headline, { bold: true, fontSize: 9 });
  w.table({
    head: [["Atribut", "Nilai"]],
    body: [
      ["Target", `${pdfText(profile.target)} (${KIND_LABEL[profile.kind]})`],
      ["Diperiksa", formatDateId(profile.checkedAt)],
      ["Analis", pdfText(analyst)],
      ["Penilaian", trust ? pdfText(trust.label) : "Belum dinilai"],
      ["Skor Verifikasi", `${scoreText}${trust ? ` | metode ${pdfText(trust.version)}` : ""}`],
      ["Akun Ditemukan", `${stats.total} (dikuatkan sumber: ${stats.corroborated})`],
      ["Nama pada Profil", pdfText(tallyText(profile.names, "Tidak ada nama yang dipublikasikan"))],
      ["Username", pdfText(tallyText(profile.usernames, "Tidak ada"))],
      ["Email", pdfText(tallyText(profile.emails.map((e) => ({ value: e.value, count: 1, sources: [] })), "Tidak ada"))],
      ["Nomor Telepon", pdfText(tallyText(profile.phones.map((p) => ({ value: p.value, count: 1, sources: [] })), "Tidak ada"))],
      ["Lokasi Umum", pdfText(regions.length ? regions.slice(0, 3).map((region) => region.value).join(", ") : "Tidak ada")],
      ["Organisasi / Bisnis", pdfText(tallyText(profile.organizations, "Tidak ada", 3))],
    ],
    columnStyles: LABEL_COLUMN,
  });
  if (profile.bios.length > 0) {
    w.paragraph(`Bio: ${profile.bios.slice(0, 2).map((bio) => `"${bio.text.slice(0, 140)}" (${bio.account})`).join(" | ")}`, { fontSize: 7.8 });
  }

  w.heading("Temuan Utama & Rekomendasi");
  if (profile.findings.length === 0) w.paragraph("Belum ada temuan.");
  profile.findings.forEach((finding) => w.paragraph(`${FINDING_MARK[finding.tone]} ${finding.text}`, { fontSize: 8.2, indentMm: 3 }));
  w.paragraph("Rekomendasi:", { bold: true, fontSize: 8.3 });
  if (profile.recommendations.length === 0) w.paragraph("Tidak ada rekomendasi khusus.", { indentMm: 3 });
  profile.recommendations.forEach((item, index) => w.paragraph(`${index + 1}. ${item}`, { fontSize: 8.1, indentMm: 3 }));

  if (report.ai) {
    w.heading("Profil AI dan Bukti");
    writeAi(w, report.ai, original.nodes);
  }

  if (trust) {
    w.heading("Rincian Penilaian");
    w.table({
      head: [["Faktor", "Bobot", "Skor"]],
      body: trust.factors.map((factor) => [pdfText(factor.label), `${factor.weight}%`, factor.score === null ? "Tidak tersedia" : `${factor.score}/100`]),
      columnStyles: { 0: { cellWidth: 100, fontStyle: "bold" }, 1: { halign: "center" }, 2: { halign: "center" } },
    });
    if (trust.adjustments.length > 0) {
      w.table({
        head: [["Pengurangan Skor", "Rincian", "Poin"]],
        body: trust.adjustments.map((item) => [pdfText(item.label), pdfText(item.detail), String(item.points)]),
        columnStyles: { 0: { cellWidth: 50, fontStyle: "bold" }, 2: { cellWidth: 16, halign: "center" } },
      });
    }
    if (trust.reasons.length > 0) w.paragraph(`Skor tidak dihitung: ${trust.reasons.join(" ")}`);
    w.paragraph(`Bobot faktor yang tersedia: ${trust.coverage}%.`, { fontSize: 7.8 });
  }

  w.heading("Akun yang Ditemukan");
  if (stats.total === 0) {
    w.paragraph("Tidak ada akun yang ditemukan. Ini tidak berarti identitas tersebut tidak ada.");
  } else {
    const strengths = (["corroborated", "username_only", "unverified"] as const).filter((key) => stats[key] > 0);
    w.paragraph(`Kekuatan bukti: ${strengths.map((key) => `${STRENGTH_LABEL[key]} ${stats[key]}`).join(", ")}.`);
    if (profile.categories.length > 0) w.paragraph(`Kategori platform: ${profile.categories.map((c) => `${c.value} ${c.count}`).join(", ")}.`);
    w.table({
      head: [["Platform", "Akun", "Bukti dan Sumber", "Nama pada Profil", "Skor Bot"]],
      body: profile.accounts.map((account) => [
        `${pdfText(account.site)}\n${pdfText(account.category)}`,
        pdfText(account.url ? account.url.replace(/^https?:\/\/(www\.)?/i, "") : account.handle),
        `${STRENGTH_LABEL[account.strength]}\n${pdfText(account.source)}${account.confidence ? ` | user-scanner: ${account.confidence}` : ""}`,
        pdfText(account.name),
        account.instagram?.botScore != null ? `IG ${account.instagram.botScore}/100` : account.automation !== null ? `${account.automation}/100` : "-",
      ]),
      columnStyles: { 0: { cellWidth: 30, fontStyle: "bold" }, 1: { cellWidth: 48 }, 2: { cellWidth: 44 }, 4: { cellWidth: 20, halign: "center" } },
    });
    w.paragraph("Akun yang hanya cocok pada username dapat dimiliki orang lain. Kesamaan username bukan bukti pemilik yang sama.", { fontSize: 7.8 });
  }

  const instagram = profile.accounts.flatMap((account) => (account.instagram ? [{ handle: account.handle, detection: account.instagram }] : []));
  const instagramSource = report.sources.find((source) => source.name === "Deteksi bot Instagram (Apify)");
  if (instagram.length > 0 || instagramSource) {
    w.heading("Deteksi Bot Instagram");
    if (instagramSource) w.paragraph(instagramSource.message, { fontSize: 7.8 });
    if (instagram.length > 0) {
      w.table({
        head: [["Akun", "Status", "Skor Bot", "Keyakinan", "Pengikut / Mengikuti", "Posting"]],
        body: instagram.map(({ handle, detection: d }) => [
          pdfText(handle),
          instagramStatus(d),
          d.botScore == null ? "-" : `${d.botScore}/100`,
          d.confidence == null ? "-" : `${Math.round(d.confidence * 100)}%`,
          `${d.metrics?.followers?.toLocaleString("id-ID") ?? "-"} / ${d.metrics?.following?.toLocaleString("id-ID") ?? "-"}`,
          d.metrics?.postsCount?.toLocaleString("id-ID") ?? "-",
        ]),
        columnStyles: { 0: { cellWidth: 36, fontStyle: "bold" }, 1: { cellWidth: 36, fontStyle: "bold" } },
        didParseCell: colorColumn(1, flagColor),
      });
    }
    w.paragraph("Model berbasis aturan dari metadata publik dan beberapa posting terbaru. Indikasi, bukan bukti.", { fontSize: 7.8 });
  }

  const activityNodes = report.nodes.filter((node) => node.kind === "profile" && (node.activity || node.activityStatus));
  if (activityNodes.length > 0) {
    w.heading("Metrik Aktivitas Akun");
    w.table({
      head: [["Akun", "Sumber", "Sampel dan Frekuensi", "Indikasi Otomatisasi"]],
      body: activityNodes.map((node) => {
        const { activity, activityStatus, botAssessment } = node;
        const sample = activity
          ? `${activity.sampleSize} ${activity.sampleKind === "posts" ? "posting" : "peristiwa"} dalam ${activity.windowHours.toLocaleString("id-ID")} jam\nFrekuensi per hari: ${activity.postsPerDay ?? "-"}${activity.duplicatePercent != null ? `\nKonten berulang: ${activity.duplicatePercent}%` : ""}`
          : "Belum tersedia";
        const bot = `${botAssessment?.score != null ? `${botAssessment.score}/100 (${botAssessment.coverage}% cakupan)\n` : ""}${botAssessment?.label ?? "Belum dapat dinilai"}`;
        return [pdfText(node.label), pdfText(activity?.source ?? activityStatus?.provider), pdfText(sample), pdfText(bot)];
      }),
      columnStyles: { 0: { cellWidth: 34, fontStyle: "bold" }, 1: { cellWidth: 34 } },
    });
  }

  w.heading("Kontak dan Jejak Registrasi");
  if (profile.emails.length === 0 && profile.phones.length === 0) {
    w.paragraph("Tidak ada email atau nomor telepon pada graph.");
  } else {
    w.table({
      head: [["Kontak", "Asal", "Sumber", "Catatan"]],
      body: [
        ...profile.emails.map((e) => [pdfText(e.value), pdfText(e.origin), pdfText(e.source), pdfText(e.flags.join("; "), "-")]),
        ...profile.phones.map((p) => [pdfText(p.value), pdfText(p.origin), pdfText(p.source), pdfText(p.info, "-")]),
      ],
      columnStyles: { 0: { cellWidth: 56, fontStyle: "bold" } },
      didParseCell: colorColumn(3, flagColor),
    });
  }
  if (profile.registeredPlatforms.length > 0) {
    w.paragraph(`Platform yang melaporkan email/nomor terdaftar (${profile.registeredPlatforms.length}): ${pdfText(profile.registeredPlatforms.join(", "))}.`);
  }
  const technicalNodes = report.nodes.filter((node) => node.kind === "domain" || (node.kind === "phone_info" && node.evidence === "metadata"));
  if (technicalNodes.length > 0) {
    w.table({
      head: [["Pemeriksaan Domain / Metadata Nomor", "Sumber", "Keterangan"]],
      body: technicalNodes.map((node) => [pdfText(node.label), pdfText(node.source), pdfText(node.detail, "-")]),
      columnStyles: { 0: { cellWidth: 56, fontStyle: "bold" } },
    });
    w.paragraph("Metadata nomor menjelaskan penomoran atau registrasi, bukan lokasi seseorang.", { fontSize: 7.8 });
  }

  if (regions.length > 0) {
    w.heading("Lokasi Umum yang Dipublikasikan");
    w.table({
      head: [["Kota, Wilayah, atau Negara", "Sumber Profil"]],
      body: regions.map((region) => [pdfText(region.value), pdfText(region.sources.join(", "))]),
      columnStyles: { 0: { cellWidth: 62, fontStyle: "bold" } },
    });
    w.paragraph("Dicantumkan oleh profil; bukan lokasi terkini atau konfirmasi bahwa profil itu milik target.", { fontSize: 7.8 });
  }

  if (profile.places.length > 0) {
    w.heading("Lokasi Bisnis (Google Maps)");
    w.table({
      head: [["Bisnis", "Alamat", "Cocok pada", "Status Listing"]],
      body: profile.places.map((place) => [
        `${pdfText(place.name)}\n${pdfText(place.category, "Tempat")}`,
        pdfText([place.address ?? "Alamat jalan tidak tersedia", [place.city, place.region, place.postalCode, place.countryCode].filter(Boolean).join(", ")].filter(Boolean).join("\n")),
        `${place.matchedBy === "phone" ? "Nomor" : "Domain"} ${pdfText(place.matchedValue)}`,
        place.closed ? (place.closed === "permanent" ? "Tutup permanen" : "Tutup sementara") : place.unclaimed ? "Belum diklaim" : "Diklaim pemilik",
      ]),
      columnStyles: { 0: { cellWidth: 44, fontStyle: "bold" }, 3: { cellWidth: 30 } },
      didParseCell: colorColumn(3, flagColor),
    });
    w.paragraph("Alamat yang diiklankan bisnis pada listing publik, bukan posisi seseorang.", { fontSize: 7.8 });
  }

  if (profile.reports.length > 0) {
    w.heading("Laporan Penyalahgunaan");
    w.table({
      head: [["Sumber", "Kekuatan", "Rincian", "Terakhir Terlihat"]],
      body: profile.reports.map((hit) => [
        pdfText(hit.source),
        hit.strength === "strong" ? "Kuat" : "Lemah",
        pdfText(hit.detail),
        hit.lastSeen ? new Date(hit.lastSeen).toLocaleDateString("id-ID") : "-",
      ]),
      columnStyles: { 0: { cellWidth: 40, fontStyle: "bold" }, 1: { cellWidth: 20, fontStyle: "bold" } },
      didParseCell: colorColumn(1, flagColor),
    });
  }

  w.heading("Hubungan Antar Temuan");
  const labels = new Map(report.nodes.map((node) => [node.id, node.label]));
  const relations = report.edges.filter((edge) => edge.from !== edge.to && labels.has(edge.from) && labels.has(edge.to));
  if (relations.length === 0) {
    w.paragraph("Belum ada hubungan yang dapat digambarkan.");
  } else {
    w.table({
      head: [["Dari", "Hubungan", "Ke", "Kekuatan"]],
      body: relations.slice(0, RELATION_LIMIT).map((edge) => [
        pdfText(labels.get(edge.from)),
        pdfText(edge.label),
        pdfText(labels.get(edge.to)),
        edge.evidence === "candidate" ? "Kandidat" : "Dari sumber",
      ]),
      columnStyles: { 0: { cellWidth: 46, fontStyle: "bold" }, 2: { cellWidth: 46, fontStyle: "bold" }, 3: { cellWidth: 24 } },
    });
    if (relations.length > RELATION_LIMIT) w.paragraph(`${relations.length - RELATION_LIMIT} hubungan lainnya tersedia di graph interaktif aplikasi.`, { fontSize: 7.8 });
  }

  w.heading("Sumber Data");
  w.table({
    head: [["Sumber", "Status", "Keterangan"]],
    body: report.sources.map((source) => [pdfText(source.name), SOURCE_STATUS[source.status] ?? source.status, pdfText(source.message, "-")]),
    columnStyles: { 0: { cellWidth: 50, fontStyle: "bold" }, 1: { cellWidth: 28, fontStyle: "bold" } },
    didParseCell: colorColumn(1, sourceColor),
  });
  report.notices.forEach((notice) => w.paragraph(`- ${notice}`, { fontSize: 7.8, indentMm: 3 }));

  w.heading("Metode dan Batasan");
  w.paragraph(
    `Laporan ini disusun otomatis dari sumber publik (OSINT) dan heuristik transparan ${trust?.version ?? ""}; bukan probabilitas terkalibrasi, verifikasi identitas, atau pemeriksaan catatan kriminal. "Tidak ada laporan" berarti tidak ditemukan pada basis data yang diperiksa.`,
  );
  w.paragraph("Setiap nilai berasal dari akun atau sumber yang disebutkan dan tidak ditebak. Keputusan akhir tetap pada analis. Dokumen memuat data pribadi: simpan dan bagikan sesuai kebijakan instansi.");

  stampCleanFooters(w.doc, documentId);
  return { doc: w.doc, fileName: `GUARDIANS-Profil-OSINT-${fileSlug(profile.target)}-${day}.pdf` };
}
