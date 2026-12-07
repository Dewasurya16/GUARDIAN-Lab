import { describe, expect, it } from "vitest";
import { buildSecurityAlertEmail } from "@/lib/email/security-alert";

const AT = new Date("2026-12-07T10:40:00Z");

describe("buildSecurityAlertEmail", () => {
  it.each([
    ["authenticator_added", "Authenticator baru dipasang"],
    ["authenticator_recovered", "Authenticator dihapus lewat pemulihan email"],
    ["authenticator_reset_by_admin", "Authenticator direset oleh admin"],
    ["authenticator_replaced", "Authenticator dipindah ke HP baru"],
  ] as const)("names what happened for %s, with the time in WIB", (kind, heading) => {
    const email = buildSecurityAlertEmail({ kind, at: AT }, "https://guardians.example");
    expect(email.html).toContain(heading);
    expect(email.html).toContain("17.40 WIB");
    expect(email.subject.startsWith("[GUARDIANS] Peringatan keamanan")).toBe(true);
  });

  it("adds the request IP and device when given", () => {
    const email = buildSecurityAlertEmail(
      { kind: "authenticator_recovered", at: AT, context: { ipAddress: null, device: "Safari di iOS" } },
      "https://guardians.example",
    );
    expect(email.text).toContain("Alamat IP: Tidak tercatat");
    expect(email.text).toContain("Perangkat: Safari di iOS");
  });

  it("tells the reader what to do if it was not them, and never asks for a code", () => {
    const email = buildSecurityAlertEmail({ kind: "authenticator_added", at: AT }, "https://guardians.example");
    expect(email.text).toMatch(/Bukan Anda\?/);
    expect(email.text).toMatch(/admin SOC/);
    expect(email.text).not.toMatch(/\d{6}/);
    expect(email.html).not.toContain("—");
  });
});
