import { describe, expect, it } from "vitest";
import {
  ApprovalStatusSchema,
  DataClassificationSchema,
  IocInputSchema,
  SecurityModuleSchema,
  TriageRequestSchema,
  TriageResultSchema,
  normalizeIocValue,
} from "@/lib/schemas/security";

describe("Canonical Security Schemas (src/lib/schemas/security.ts)", () => {
  it("validates allowed data classifications and rejects unknown values", () => {
    expect(DataClassificationSchema.parse("internal_sensitive")).toBe("internal_sensitive");
    expect(DataClassificationSchema.parse("public_ioc")).toBe("public_ioc");
    expect(() => DataClassificationSchema.parse("unrestricted")).toThrow();
  });

  it("validates all 4 supported security modules and approval statuses", () => {
    expect(SecurityModuleSchema.options).toEqual([
      "osint_phishing",
      "malware_scan",
      "web_security",
      "os_hardening",
      "network_anomaly",
    ]);
    expect(ApprovalStatusSchema.options).toEqual([
      "pending",
      "approved",
      "rejected",
      "expired",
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

  it("validates TriageRequestSchema and TriageResultSchema contracts", () => {
    const req = TriageRequestSchema.parse({
      title: "Suspicious login portal reported by employee",
      description: "Received phishing link targeting instansi portal",
      module: "osint_phishing",
      declaredClassification: "public_ioc",
      iocs: [
        {
          iocType: "domain",
          value: "g00gle-verify.xyz",
        },
      ],
    });

    expect(req.module).toBe("osint_phishing");
    expect(req.iocs).toHaveLength(1);

    const result = TriageResultSchema.parse({
      riskScore: 84,
      severity: "high",
      verdict: "malicious",
      summary: "Likely phishing lookalike domain targeting institutional credentials.",
      recommendedActions: [
        {
          actionType: "block_domain",
          summary: "Block domain on institutional DNS resolver",
          requiresApproval: true,
          targetResource: "g00gle-verify.xyz",
        },
      ],
      requiresHumanApproval: true,
    });

    expect(result.riskScore).toBe(84);
    expect(result.requiresHumanApproval).toBe(true);
  });
});
