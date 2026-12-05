import { describe, expect, it } from "vitest";
import {
  DataClassificationSchema,
  IocInputSchema,
  SecurityModuleSchema,
  normalizeIocValue,
} from "@/lib/schemas/security";

describe("Canonical Security Schemas (src/lib/schemas/security.ts)", () => {
  it("validates allowed data classifications and rejects unknown values", () => {
    expect(DataClassificationSchema.parse("internal_sensitive")).toBe("internal_sensitive");
    expect(DataClassificationSchema.parse("public_ioc")).toBe("public_ioc");
    expect(() => DataClassificationSchema.parse("unrestricted")).toThrow();
  });

  it("validates the supported security modules", () => {
    expect(SecurityModuleSchema.options).toEqual([
      "osint_phishing",
      "malware_scan",
      "web_security",
      "os_hardening",
      "network_anomaly",
    ]);
  });

  it("validates SHA-256 IOC strictly and normalizes values safely", () => {
    const validSha = "a".repeat(64);
    const parsed = IocInputSchema.parse({
      iocType: "sha256",
      value: validSha.toUpperCase(),
      classification: "public_ioc",
    });

    expect(parsed.value).toBe(validSha.toUpperCase());
    expect(normalizeIocValue("sha256", parsed.value)).toBe(validSha);
    expect(normalizeIocValue("domain", "  HTTPS://Login.Example.COM.  ")).toBe("login.example.com");

    expect(() =>
      IocInputSchema.parse({
        iocType: "sha256",
        value: "not-a-valid-sha256-hash",
      }),
    ).toThrow(/SHA-256/i);
  });
});
