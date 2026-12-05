import { z } from "zod";
import type { SourceResult } from "@/features/data-breach/types";

const ENDPOINT = "https://api.lunarcyber.com/domain-exposure";
const ResponseSchema = z.object({
  domain: z.string(),
  status: z.string(),
  report: z.unknown(),
});
const SummarySchema = z.object({
  summary: z.object({ infostealer_events: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }),
});

/** Only the aggregate event count is retained. Provider payloads never leave this adapter. */
export async function fetchInfostealerExposure(domain: string): Promise<SourceResult> {
  const result = (status: SourceResult["status"], message: string, records = 0): SourceResult => ({
    id: "lunar_infostealer", status, message, records,
  });

  try {
    const url = new URL(ENDPOINT);
    url.searchParams.set("domain", domain);
    const response = await fetch(url, {
      headers: { accept: "application/json" }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 429) return result("kuota_habis", "Lunar membatasi permintaan. Coba lagi nanti.");
    if (response.status === 401 || response.status === 403) return result("akses_ditolak", "Lunar tidak mengizinkan pencarian ini.");
    if (!response.ok) return result("gangguan", "Lunar tidak dapat menyelesaikan pencarian.");

    const parsed = ResponseSchema.safeParse(await response.json());
    if (!parsed.success || parsed.data.domain !== domain) return result("gangguan", "Jawaban Lunar tidak sesuai dengan domain yang dicari.");
    if (parsed.data.status === "GENERATING_REPORT") return result("diproses", "Lunar sedang menyiapkan laporan. Coba cari lagi nanti.");
    if (parsed.data.status === "NOT_AUTHORIZED") return result("akses_ditolak", "Lunar tidak mengizinkan pencarian ini.");

    const summary = SummarySchema.safeParse(parsed.data.report);
    if (parsed.data.status !== "REPORT_READY" || !summary.success) return result("gangguan", "Ringkasan Lunar tidak dapat dibaca.");

    const events = summary.data.summary.infostealer_events;
    return result(events ? "berhasil" : "tidak_ada_hasil", "Cakupan Lunar: 12 bulan terakhir. Jumlah kejadian bukan jumlah akun unik.", events);
  } catch {
    return result("gangguan", "Tidak dapat membaca jawaban dari Lunar. Coba lagi nanti.");
  }
}
