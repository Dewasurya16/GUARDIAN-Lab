import { describe, expect, it } from "vitest";
import {
  IDENTITY_TOOL_IDS, TOOL_PRESETS, estimateSeconds, formatEstimate, legacyTools, presetOf, toolSelectionText,
} from "@/features/identity-osint/tools";

const usernameOnly = { username: true, email: false, phone: false };

describe("identity tool presets", () => {
  it("full runs every tool and standard extends fast with the free registration/footprint tools and AI", () => {
    expect([...TOOL_PRESETS.full]).toEqual([...IDENTITY_TOOL_IDS]);
    for (const id of TOOL_PRESETS.fast) expect(TOOL_PRESETS.standard).toContain(id);
    expect([...TOOL_PRESETS.standard].filter(id => !TOOL_PRESETS.fast.includes(id)).sort()).toEqual(["ai", "holehe", "ignorant", "user_scanner"]);
  });

  it("names a selection after the preset it matches in any order, otherwise custom", () => {
    expect(presetOf([...TOOL_PRESETS.fast].reverse())).toBe("fast");
    expect(presetOf(TOOL_PRESETS.standard)).toBe("standard");
    expect(presetOf(TOOL_PRESETS.full)).toBe("full");
    expect(presetOf([...TOOL_PRESETS.fast, "ai"])).toBe("custom");
    expect(presetOf([...TOOL_PRESETS.fast, ...TOOL_PRESETS.fast])).toBe("fast");
  });
});

describe("legacy boolean requests (Telegram, MCP, older clients)", () => {
  it("maps the defaults to the full search", () => {
    expect(presetOf(legacyTools({ includeAi: true, includeRegistrations: true }))).toBe("full");
  });

  it("maps paid providers off to the standard preset", () => {
    expect(presetOf(legacyTools({ includeAi: true, includeSocialProviders: false, includeRegistrations: true }))).toBe("standard");
  });

  it("keeps the Telegram bot's tools unchanged", () => {
    expect(legacyTools({ includeAi: false, includeSocialProviders: false, includeRegistrations: true }))
      .toEqual(["maigret", "sherlock", "user_scanner", "contact_lookup", "holehe", "ignorant", "profile_check", "pivot"]);
  });

  it("lets paid providers follow includeAi when not given", () => {
    expect(legacyTools({ includeAi: false, includeRegistrations: false })).not.toContain("instagram_bot");
    expect(legacyTools({ includeAi: true, includeRegistrations: false })).toContain("instagram_bot");
  });
});

describe("duration estimate", () => {
  it("sums the slowest selected tool of each stage for a username search", () => {
    expect(estimateSeconds(TOOL_PRESETS.fast, usernameOnly)).toBe(65);
    expect(estimateSeconds(TOOL_PRESETS.standard, usernameOnly)).toBe(175);
    expect(estimateSeconds(TOOL_PRESETS.full, usernameOnly)).toBe(280);
  });

  it("counts lookup tools only for the inputs given", () => {
    expect(estimateSeconds(TOOL_PRESETS.fast, { username: false, email: true, phone: false })).toBe(20);
    // username + email, standard: lookup stage is user-scanner on the username (85 s), not 85 + 50.
    expect(estimateSeconds(TOOL_PRESETS.standard, { username: true, email: true, phone: false })).toBe(175);
  });

  it("formats seconds below 90 as seconds and longer as half minutes", () => {
    expect(formatEstimate(65)).toBe("±65 dtk");
    expect(formatEstimate(175)).toBe("±3 mnt");
    expect(formatEstimate(280)).toBe("±4,5 mnt");
  });
});

describe("tool selection text", () => {
  it("lists selected and skipped tools under the preset name", () => {
    const text = toolSelectionText({ selected: [...TOOL_PRESETS.fast], preset: "fast" });
    expect(text.startsWith("Preset Cepat · dipilih: Maigret, Sherlock")).toBe(true);
    expect(text).toContain("tidak dipilih:");
  });

  it("omits the skipped part when every tool was selected", () => {
    expect(toolSelectionText({ selected: [...TOOL_PRESETS.full], preset: "full" })).not.toContain("tidak dipilih");
  });
});

describe("request schema: tools", async () => {
  const { IdentityRequestSchema, resolveIdentityTools } = await import("@/lib/tools/identity-osint");

  it("collapses duplicate tool IDs", () => {
    expect(IdentityRequestSchema.parse({ target: "jane", tools: ["maigret", "maigret"] }).tools).toEqual(["maigret"]);
  });

  it("rejects unknown tool IDs", () => {
    expect(IdentityRequestSchema.safeParse({ target: "jane", tools: ["nmap"] }).success).toBe(false);
  });

  it("rejects a username search without a username tool, with a message the form can show", () => {
    const result = IdentityRequestSchema.safeParse({ target: "jane", tools: ["holehe"] });
    expect(result.success).toBe(false);
    const issue = result.error!.issues.find(i => i.path[0] === "tools");
    expect(issue?.message).toBe("Pilih minimal satu tool pencarian username: Maigret, Sherlock, atau user-scanner.");
  });

  it("accepts an email search with no selectable tool (abuse reports still run)", () => {
    expect(IdentityRequestSchema.safeParse({ target: "a@example.com", tools: [] }).success).toBe(true);
  });

  it("resolves a request without tools from the legacy booleans", () => {
    expect([...resolveIdentityTools(IdentityRequestSchema.parse({ target: "jane" }))]).toEqual([...TOOL_PRESETS.full]);
  });

  it("ignores the legacy booleans once tools are given", () => {
    expect([...resolveIdentityTools(IdentityRequestSchema.parse({ target: "jane", tools: ["sherlock"], includeAi: true }))]).toEqual(["sherlock"]);
  });
});
