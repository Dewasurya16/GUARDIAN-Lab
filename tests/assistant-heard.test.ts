import { describe, expect, it } from "vitest";
import { CONTINUE_WAIT_MS, continuation, correctHeard, isDangling } from "@/features/assistant/heard";

describe("correctHeard", () => {
  it("turns known mishearings into the app's terms", () => {
    expect(correctHeard("cek fishing di email kantor")).toBe("cek phishing di email kantor");
    expect(correctHeard("periksa malwer dari lampiran")).toBe("periksa malware dari lampiran");
    expect(correctHeard("cari data bris domain kantor")).toBe("cari data breach domain kantor");
    expect(correctHeard("Jalan, kan?")).toBe("jalankan?");
  });
  it("fixes what the transcription model actually misheard (measured 2026-12-05)", () => {
    expect(correctHeard("check fishing di email Canter")).toBe("cek phishing di email kantor");
    expect(correctHeard("Cek reputation domain contoh .co.id.")).toBe("Cek reputasi domain contoh.co.id.");
  });
  it("never changes a value the user said", () => {
    expect(correctHeard("cek fishing titik com")).toBe("cek fishing titik com");
    expect(correctHeard("cek username fishing")).toBe("cek username fishing");
    expect(correctHeard("buka fishing.com")).toBe("buka fishing.com");
    expect(correctHeard("email fishing@kantor.go.id")).toBe("email fishing@kantor.go.id");
  });
  it("leaves words that merely contain a mishearing alone", () => {
    expect(correctHeard("phishingnya")).toBe("phishingnya");
    expect(correctHeard("fishingnya")).toBe("fishingnya");
    expect(correctHeard("checklist")).toBe("checklist");
  });
  it("gives the same text when applied twice", () => {
    const once = correctHeard("check fishing lalu malwer di Canter");
    expect(correctHeard(once)).toBe(once);
  });
});

describe("isDangling", () => {
  it("sees a sentence that stopped in the middle", () => {
    for (const t of ["periksa domain", "cek", "buka halaman OSINT lalu", "email john et", "contoh titik", "periksa domain.", "Buka halaman"]) expect(isDangling(t), t).toBe(true);
  });
  it("lets a finished sentence through", () => {
    for (const t of ["buka log audit", "jalankan", "periksa contoh titik com", "ya", "batal", "dua"]) expect(isDangling(t), t).toBe(false);
  });
});

describe("continuation", () => {
  it("keeps a dangling first piece and joins the next one", () => {
    expect(continuation(null, "periksa domain", false)).toEqual({ kind: "keep", text: "periksa domain", pieces: 1 });
    expect(continuation({ text: "periksa domain", pieces: 1 }, "contoh titik com", false)).toEqual({ kind: "handle", text: "periksa domain contoh titik com" });
  });
  it("joins at most three pieces", () => {
    expect(continuation({ text: "periksa domain", pieces: 1 }, "contoh titik", false)).toEqual({ kind: "keep", text: "periksa domain contoh titik", pieces: 2 });
    expect(continuation({ text: "periksa domain contoh titik", pieces: 2 }, "dan", false)).toEqual({ kind: "handle", text: "periksa domain contoh titik dan" });
  });
  it("drops the full stop the transcription put after the first piece", () => {
    expect(continuation({ text: "Periksa domain.", pieces: 1 }, "contoh.com.", false)).toEqual({ kind: "handle", text: "Periksa domain contoh.com." });
  });
  it("never waits while a confirmation or a choice is pending", () => {
    expect(continuation(null, "periksa domain", true)).toEqual({ kind: "handle", text: "periksa domain" });
  });
  it("stops waiting past 800 characters", () => {
    const step = continuation(null, `${"x ".repeat(500)}dan`, false);
    expect(step.kind).toBe("handle");
    expect(step.text.length).toBeLessThanOrEqual(800);
  });
  it("waits five seconds for the rest", () => {
    expect(CONTINUE_WAIT_MS).toBe(5000);
  });
});
