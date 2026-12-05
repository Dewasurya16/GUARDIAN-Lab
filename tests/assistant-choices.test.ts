import { describe, expect, it } from "vitest";
import { ASSISTANT_FEATURES, ASSISTANT_PAGES, spokenName } from "@/features/assistant/catalog";
import { choiceReply, choiceStep, NUMBER_WORDS, pickChoice, type ChoiceOption } from "@/features/assistant/choices";

const o = (id: string, title: string, spoken: string): ChoiceOption => ({ id, title, spoken });
const opts = [o("phishing", "Phishing & Email", "pemeriksaan phishing"), o("data-breach", "Data Breach: Kebocoran Data Domain", "pencarian kebocoran data"),
  o("web-security", "Web Security Scan", "pemeriksaan keamanan situs")];

describe("pickChoice", () => {
  it("reads a number, an ordinal or a name", () => {
    for (const [said, i] of [["dua", 1], ["2", 1], ["nomor tiga", 2], ["yang pertama", 0], ["kedua", 1], ["ke dua", 1], ["Pilihan satu, ya.", 0], ["phishing", 0],
      ["yang kebocoran data", 1], ["keamanan situs", 2]] as const) expect(pickChoice(said, opts), said).toBe(i);
  });
  it("reads a refusal as cancel, unless a number follows it", () => {
    for (const said of ["batal", "nggak jadi", "tidak"]) expect(pickChoice(said, opts), said).toBe("cancel");
    expect(pickChoice("bukan, yang kedua", opts)).toBe(1);
  });
  it("gives up on anything else", () => {
    for (const said of ["lima", "satu atau dua", "pemeriksaan", "cuaca hari ini", ""]) expect(pickChoice(said, opts), said).toBeNull();
  });
});

describe("choiceReply and choiceStep", () => {
  it("reads the options with numbers", () => {
    expect(choiceReply(opts.slice(0, 2))).toBe("Mau yang mana? Satu, pemeriksaan phishing. Dua, pencarian kebocoran data. Sebutkan nomornya.");
    expect(choiceReply(opts.slice(0, 2), "Ini layanan yang bisa saya bantu.")).toMatch(/^Ini layanan yang bisa saya bantu\. Satu, /);
    expect(NUMBER_WORDS).toHaveLength(7);
  });
  it("asks once more, then lets the user move on", () => {
    expect(choiceStep("cuaca", opts, 0)).toEqual({ kind: "again", reply: "Maaf, sebutkan nomornya saja, satu sampai tiga." });
    expect(choiceStep("cuaca", opts, 1)).toEqual({ kind: "drop" });
    expect(choiceStep("dua", opts, 1)).toEqual({ kind: "pick", index: 1 });
    expect(choiceStep("batal", opts, 0)).toEqual({ kind: "cancel" });
  });
});

describe("spoken names", () => {
  it("gives every feature an Indonesian name for Dian to say", () => {
    expect(ASSISTANT_FEATURES.every(f => f.spoken && !/scan|audit$|security/i.test(f.spoken))).toBe(true);
    expect(spokenName(ASSISTANT_FEATURES.find(f => f.id === "web-security")!)).toBe("pemeriksaan keamanan situs");
    expect(spokenName(ASSISTANT_PAGES.find(p => p.id === "audit-logs")!)).toBe("Log Audit");
    expect(spokenName(ASSISTANT_PAGES.find(p => p.id === "network-anomaly")!)).toBe("anomali jaringan");
  });
});
