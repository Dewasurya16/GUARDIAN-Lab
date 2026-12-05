import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings } from "@/components/assistant/dian-settings";
import { alertText, EXPLAIN_MESSAGE, morningDue, newCriticalCases, reactionFor, resultModuleFor, wibDay } from "@/features/assistant/dian-speech";

const wib = (day: number, hour: number) => new Date(Date.UTC(2026, 11, day, hour - 7, 0));

describe("Dian settings", () => {
  it("falls back to defaults for anything missing or wrong", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("not json")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(JSON.stringify({ rate: 9, fillers: "yes", side: "top" }))).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(JSON.stringify({ rate: 1.15, fillers: false, motion: "calm", side: "left", hidden: true }))).toMatchObject({ rate: 1.15, fillers: false, motion: "calm", side: "left", hidden: true });
  });
});

describe("new critical cases", () => {
  const c = (id: string, severity: "critical" | "high") => ({ id, code: `KS-${id}`, title: `Kasus ${id}`, severity });
  it("reports only critical cases not seen before, and nothing on the very first look", () => {
    expect(newCriticalCases(null, [c("a", "critical")])).toEqual({ fresh: [], seen: ["a"] });
    expect(newCriticalCases(["a"], [c("a", "critical"), c("b", "critical"), c("x", "high")])).toEqual({ fresh: [c("b", "critical")], seen: ["a", "b"] });
  });
  it("speaks the count in plain words", () => {
    expect(alertText(1)).toBe("Ada 1 kasus kritis baru.");
    expect(alertText(3)).toBe("Ada 3 kasus kritis baru.");
  });
});

describe("morning briefing", () => {
  it("is offered once per WIB day", () => {
    expect(wibDay(wib(6, 1))).toBe("2026-12-06");
    expect(morningDue(null, wib(6, 8))).toBe(true);
    expect(morningDue("2026-12-06", wib(6, 23))).toBe(false);
    expect(morningDue("2026-12-05", wib(6, 8))).toBe(true);
  });
});

describe("reaction to a scan result", () => {
  it("is alarmed by danger, relieved when safe, thoughtful in between", () => {
    expect(reactionFor("critical")).toMatchObject({ cue: "alert", note: "Hasilnya berbahaya. Mau saya jelaskan?" });
    expect(reactionFor("high").cue).toBe("alert");
    expect(reactionFor("medium")).toMatchObject({ cue: "think" });
    expect(reactionFor("low")).toMatchObject({ cue: "happy", note: "Hasilnya aman." });
  });
  it("knows which job list to check for each module page", () => {
    expect(resultModuleFor("/dashboard/modules/malware-scan")).toBe("malware_scan");
    expect(resultModuleFor("/dashboard/modules/web-security")).toBe("web_security");
    expect(resultModuleFor("/dashboard/riwayat")).toBeNull();
  });
  it("asks for a plain explanation", () => {
    expect(EXPLAIN_MESSAGE).toContain("bahasa awam");
  });
});
