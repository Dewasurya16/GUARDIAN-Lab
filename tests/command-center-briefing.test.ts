import { describe, expect, it } from "vitest";
import { briefingFacts, parseBriefing } from "@/features/command-center/briefing";
import type { CommandStats } from "@/features/command-center/stats";

const day = (date: string, total: number, high = 0) => ({ date, low: total - high, medium: 0, high, critical: 0, total });

function stats(overrides: Partial<CommandStats> = {}): CommandStats {
  return {
    range: { days: 7, from: "2026-11-29T00:00:00.000Z", to: "2026-12-05T10:00:00.000Z" },
    totals: { scans: 60, dangerous: 9, activeCases: 3, criticalCases: 1 },
    previous: { scans: 40, dangerous: 12 },
    daily: [day("2026-12-02", 10), day("2026-12-03", 10, 2), day("2026-12-04", 15, 3), day("2026-12-05", 25, 4)],
    modules: [
      { module: "web_security", count: 40, dangerous: 6 },
      { module: "malware_scan", count: 20, dangerous: 3 },
    ],
    verdicts: { malicious: 5, suspicious: 4, benign: 45, unknown: 6 },
    orbit: [
      { id: "a", code: "KS-1", title: "Login palsu bank-rahasia.internal", severity: "critical", sourceModule: "osint_phishing", indicator: "bank-rahasia.internal" },
      { id: "b", code: "KS-2", title: "Trojan di lampiran", severity: "high", sourceModule: "malware_scan", indicator: "10.0.0.5" },
      { id: "c", code: "KS-3", title: "Header hilang", severity: "medium", sourceModule: "web_security", indicator: null },
    ],
    truncated: false,
    ...overrides,
  };
}

describe("briefingFacts", () => {
  it("lists totals, daily, per-checker and case counts in plain words", () => {
    const facts = briefingFacts(stats());
    expect(facts).toContain("Rentang: 7 hari terakhir");
    expect(facts).toContain("Total pemeriksaan: 60, bertingkat bahaya tinggi atau kritis: 9");
    expect(facts).toContain("Kasus terbuka: 3 (kritis 1, tinggi 1, sedang 1, rendah 0)");
    expect(facts).toContain("Web Security: 40 pemeriksaan, 6 berbahaya");
    expect(facts).toContain("4 Des: 15 pemeriksaan, 3 berbahaya");
  });

  it("takes the critical count from the totals, since the case list is capped", () => {
    const facts = briefingFacts(stats({ totals: { scans: 60, dangerous: 9, activeCases: 50, criticalCases: 4 } }));
    expect(facts).toContain("Kasus terbuka: 50 (kritis 4,");
    expect(facts).toContain("Rincian tinggi, sedang, rendah hanya mencakup 3 kasus paling gawat.");
  });

  it("includes the previous period when it is known", () => {
    expect(briefingFacts(stats())).toContain("Periode sebelumnya (7 hari): 40 pemeriksaan, 12 berbahaya");
    expect(briefingFacts(stats({ previous: null }))).not.toContain("Periode sebelumnya");
  });

  it("compares the second half of the period with the first", () => {
    // first half 10 + 10 = 20, second half 15 + 25 = 40
    expect(briefingFacts(stats())).toContain("Paruh kedua periode: 40 pemeriksaan, paruh pertama: 20");
  });

  it("never sends case titles, codes or indicators to the model", () => {
    const facts = briefingFacts(stats());
    for (const secret of ["bank-rahasia", "10.0.0.5", "KS-1", "Trojan di lampiran"]) expect(facts).not.toContain(secret);
  });
});

describe("parseBriefing", () => {
  const valid = { ringkasan: "Minggu ini sebagian besar pemeriksaan aman, tetapi ada satu kasus gawat.", pola: "Pemeriksaan naik di akhir pekan.", saran: ["Tangani kasus kritis hari ini.", "Ingatkan staf agar tidak membuka tautan asing."] };

  it("accepts a well formed answer wrapped in extra text", () => {
    const parsed = parseBriefing(`Berikut hasilnya:\n${JSON.stringify(valid)}\nSemoga membantu.`);
    expect(parsed).toEqual(valid);
  });

  it("replaces em dashes with commas so the copy stays plain", () => {
    const parsed = parseBriefing(JSON.stringify({ ...valid, ringkasan: "Situasi tenang — tidak ada kasus baru hari ini sama sekali." }));
    expect(parsed?.ringkasan).toBe("Situasi tenang, tidak ada kasus baru hari ini sama sekali.");
  });

  it("caps advice at three items and drops the pattern when it is empty", () => {
    const parsed = parseBriefing(JSON.stringify({ ...valid, pola: "", saran: ["a satu", "b dua", "c tiga", "d empat"] }));
    expect(parsed?.saran).toEqual(["a satu", "b dua", "c tiga"]);
    expect(parsed?.pola).toBeNull();
  });

  it("rejects answers that are not JSON or miss the summary", () => {
    expect(parseBriefing("maaf, saya tidak bisa")).toBeNull();
    expect(parseBriefing(JSON.stringify({ saran: ["x"] }))).toBeNull();
    expect(parseBriefing("{not json}")).toBeNull();
  });
});

describe("briefingChatText", () => {
  it("puts the computed status first and marks the AI part as AI", async () => {
    const { briefingChatText } = await import("@/lib/ai/command-briefing");
    const { plainSummary } = await import("@/components/command-center/plain-language");
    const data = stats();
    const text = briefingChatText(plainSummary(data), 7, {
      briefing: { ringkasan: "Minggu ini cukup tenang, satu kasus kritis perlu ditangani.", pola: null, saran: ["Tangani kasus kritis hari ini."] },
      provider: "groq", modelName: "gpt-oss", generatedAt: "2026-12-05T10:00:00.000Z",
    });
    const lines = text.split("\n");
    expect(lines[0]).toBe("Ringkasan Keamanan 7 hari terakhir");
    expect(lines[1]).toBe("Status: Bahaya");
    expect(text).toContain("Analisis AI:\nMinggu ini cukup tenang");
    expect(text).toContain("1. Tangani kasus kritis hari ini.");
    expect(text).toContain("Ditulis AI (gpt-oss)");
  });

  it("still sends the status when the AI is down", async () => {
    const { briefingChatText } = await import("@/lib/ai/command-briefing");
    const { plainSummary } = await import("@/components/command-center/plain-language");
    const text = briefingChatText(plainSummary(stats()), 7, null);
    expect(text).toContain("Status: Bahaya");
    expect(text).toContain("Analisis AI sedang tidak tersedia");
  });
});
