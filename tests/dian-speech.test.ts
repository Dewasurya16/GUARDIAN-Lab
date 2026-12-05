import { describe, expect, it } from "vitest";
import { IDLE_ACTS, nextIdleAct } from "@/components/assistant/nara/pose";
import { caseSpoken, criticalReminder, historySpoken, moodIdleActs, timeGreeting, vowelSequence } from "@/features/assistant/dian-speech";

const wib = (hour: number) => new Date(Date.UTC(2026, 11, 6, hour - 7, 30));

describe("timeGreeting", () => {
  it("follows the WIB clock", () => {
    expect(timeGreeting(wib(7))).toBe("Selamat pagi");
    expect(timeGreeting(wib(12))).toBe("Selamat siang");
    expect(timeGreeting(wib(16))).toBe("Selamat sore");
    expect(timeGreeting(wib(20))).toBe("Selamat malam");
    expect(timeGreeting(wib(2))).toBe("Selamat malam");
  });
});

describe("vowelSequence", () => {
  it("gives one mouth shape per syllable, taking the first vowel of a diphthong", () => {
    expect(vowelSequence("Halo, saya Dian")).toEqual(["a", "o", "a", "a", "i", "a"]);
    expect(vowelSequence("pantau pulau")).toEqual(["a", "a", "u", "a"]);
    expect(vowelSequence("123 !!")).toEqual([]);
  });
});

describe("moodIdleActs", () => {
  it("keeps playful acts out when the situation is dangerous", () => {
    expect(moodIdleActs("bahaya")).not.toContain("hop");
    expect(moodIdleActs("bahaya")).not.toContain("stretch");
    expect(moodIdleActs("bahaya")).toContain("scan");
    expect(moodIdleActs("aman")).toEqual([...IDLE_ACTS]);
    expect(moodIdleActs(null)).toEqual([...IDLE_ACTS]);
  });

  it("feeds nextIdleAct a smaller set", () => {
    const allowed = moodIdleActs("bahaya");
    for (const r of [0, 0.3, 0.6, 0.99]) expect(allowed).toContain(nextIdleAct("scan", () => r, allowed));
  });
});

describe("criticalReminder", () => {
  it("mentions waiting critical cases only when there are any", () => {
    expect(criticalReminder(3)).toBe("Ada 3 kasus kritis yang menunggu.");
    expect(criticalReminder(0)).toBeNull();
  });
});

describe("caseSpoken", () => {
  it("reads a case in plain words without spelling out the technical indicator", () => {
    const text = caseSpoken({ code: "KS-20261205-001", title: "Domain tiruan bank daerah", severity: "critical", status: "open", sourceModule: "osint_phishing", indicator: "bank-daerah-login.example" });
    expect(text).toBe("Kasus KS-20261205-001: Domain tiruan bank daerah. Tingkat bahayanya kritis, ditemukan oleh pemeriksaan Phishing & Email, dan statusnya masih terbuka. Rincian teknisnya ada di layar. Ada yang ingin ditanyakan?");
    expect(text).not.toContain("bank-daerah-login");
  });
});

describe("historySpoken", () => {
  const row = (severity: "low" | "high" | "critical", title: string) => ({ module: "web_security" as const, severity, title });

  it("summarises what is on screen, most recent first", () => {
    expect(historySpoken([row("critical", "Header keamanan hilang"), row("low", "Situs aman"), row("high", "Tautan mencurigakan")], false)).toBe(
      "Di layar ada 3 pemeriksaan, 2 di antaranya berbahaya. Yang terbaru: Header keamanan hilang, dari Web Security, tingkat bahaya kritis. Ada yang ingin ditanyakan?",
    );
  });

  it("mentions an active filter and handles an empty list", () => {
    expect(historySpoken([row("low", "Situs aman")], true)).toContain("sesuai filter");
    expect(historySpoken([], false)).toBe("Belum ada pemeriksaan yang tampil di layar.");
  });
});

describe("visemeStep", () => {
  it("moves to the next syllable when the voice opens again, or keeps moving through a long sound", async () => {
    const { visemeStep, VISEME_START } = await import("@/features/assistant/dian-speech");
    let state = VISEME_START;
    state = visemeStep(state, 0.05, 0);
    expect(state.index).toBe(-1);
    state = visemeStep(state, 0.5, 10);
    expect(state.index).toBe(0);
    state = visemeStep(state, 0.5, 60);
    expect(state.index).toBe(0);
    state = visemeStep(state, 0.05, 90);
    state = visemeStep(state, 0.4, 120);
    expect(state.index).toBe(1);
    state = visemeStep(state, 0.4, 320);
    expect(state.index).toBe(2);
  });
});

describe("thinking fillers", () => {
  it("never repeats the previous filler and only uses the fixed list", async () => {
    const { THINKING_FILLERS, pickFiller } = await import("@/features/assistant/dian-speech");
    for (const previous of [null, ...THINKING_FILLERS]) {
      for (const r of [0, 0.4, 0.99]) {
        const next = pickFiller(previous, () => r);
        expect(THINKING_FILLERS).toContain(next);
        expect(next).not.toBe(previous);
      }
    }
  });

  it("are fixed phrases, so their audio is made once and kept", async () => {
    const { THINKING_FILLERS } = await import("@/features/assistant/dian-speech");
    const { isSharedPhrase } = await import("@/lib/assistant/voice-cache");
    for (const filler of THINKING_FILLERS) expect(isSharedPhrase(filler), filler).toBe(true);
  });
});
