import { describe, expect, it } from "vitest";
import { parseIdentityInput } from "@/lib/telegram/identity";

describe("Telegram identity input", () => {
  it.each([
    ["johndoe", { target: "johndoe", kind: "username" }],
    ["@johndoe", { target: "johndoe", kind: "username" }],
    ["johndoe, john@mail.com", { target: "johndoe", kind: "username", email: "john@mail.com" }],
    ["johndoe\n+62 812-3456-7890", { target: "johndoe", kind: "username", phone: "+62 812-3456-7890" }],
    ["john@mail.com 081234567890", { target: "john@mail.com", kind: "email", phone: "081234567890" }],
    ["+6281234567890", { target: "+6281234567890", kind: "phone" }],
  ])("parses %j", (raw, expected) => {
    expect(parseIdentityInput(`${raw}\nKasus: SPRIN/012/XII/2026\nTujuan: verifikasi akun dalam aduan penipuan`)).toEqual({ ok: true, input: expect.objectContaining(expected) });
  });
  it.each(["", "a, b", "a b c d", "john doe!", "+123456789012345678", "x@y.com, z@w.com"])("rejects %j", raw => {
    expect(parseIdentityInput(`${raw}\nKasus: SPRIN/012/XII/2026\nTujuan: verifikasi akun dalam aduan penipuan`).ok).toBe(false);
  });
});

describe("Telegram identity summary", () => {
  it("lists platforms with the email/number registered there and accounts found on them", async () => {
    const { formatIdentitySummary, renderIdentityGraphHtml } = await import("@/lib/telegram/identity");
    const report = { kind: "email", target: "a@b.com", checkedAt: "2026-12-04T00:00:00.000Z", sources: [], notices: [], searches: [],
      nodes: [{ id: "target", label: "a@b.com", kind: "target", evidence: "input", source: "Input", detail: "" },
        { id: "phone-1", label: "+6281234567890", kind: "phone_info", evidence: "input", source: "Input gabungan", detail: "" },
        { id: "platform-1", label: "Instagram", kind: "platform", evidence: "candidate", source: "holehe", url: "https://instagram.com/", detail: "" },
        { id: "p", label: "Instagram", kind: "profile", evidence: "candidate", source: "Gravatar", url: "https://instagram.com/ab", detail: "" }],
      edges: [{ from: "target", to: "platform-1", label: "email terdaftar", evidence: "candidate" }, { from: "phone-1", to: "platform-1", label: "nomor terdaftar", evidence: "candidate" },
        { from: "p", to: "platform-1", label: "akun pada platform yang sama", evidence: "candidate" }] } as never;
    const text = formatIdentitySummary(report, { target: "a@b.com", kind: "email", phone: "+6281234567890" });
    expect(text).toContain("- Instagram: a@b.com, +6281234567890 · 1 akun hasil pencarian di platform ini");
    expect(renderIdentityGraphHtml(report)).toContain("Platform terdaftar");
  });
});
