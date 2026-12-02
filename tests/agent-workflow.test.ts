import { describe, expect, it, vi } from "vitest";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import {
  runSecurityTriageWorkflow,
  type AgentPersistencePort,
} from "@/lib/ai/agent-workflow";
import type { HybridRouterConfig } from "@/lib/ai/hybrid-router";
import type { TriageResult } from "@/lib/schemas/security";

const TEST_ROUTER_CONFIG: HybridRouterConfig = {
  ollamaBaseUrl: "http://127.0.0.1:11434/v1",
  ollamaModel: "qwen2.5:14b",
  cloudProvider: "gemini",
  geminiApiKey: "dummy-gemini-key",
  geminiModel: "gemini-2.0-flash",
  groqModel: "llama-3.3-70b-versatile",
  internalDomains: ["instansi.go.id"],
};

function createFakePersistence() {
  const approvals: unknown[] = [];
  const audits: unknown[] = [];
  const incidentUpdates: unknown[] = [];

  const port: AgentPersistencePort = {
    createPendingApproval: vi.fn(async (input) => {
      approvals.push(input);
      return { id: "33333333-3333-4333-8333-333333333333" };
    }),
    updateIncidentAfterTriage: vi.fn(async (input) => {
      incidentUpdates.push(input);
    }),
    appendAuditLog: vi.fn(async (entry) => {
      audits.push(entry);
    }),
  };

  return { port, approvals, audits, incidentUpdates };
}

describe("LangGraph.js Security Triage Workflow (src/lib/ai/agent-workflow.ts)", () => {
  it("runs clean public_ioc OSINT triage, routes to cloud, and writes audit trail", async () => {
    const fakeDb = createFakePersistence();

    const output = await runSecurityTriageWorkflow(
      {
        incidentId: "11111111-1111-4111-8111-111111111111",
        title: "Routine public domain reputation check",
        description: "Verify partner domain example.org",
        module: "osint_phishing",
        declaredClassification: "public_ioc",
        iocs: [{ iocType: "domain", value: "example.org" }],
      },
      {
        routerConfig: TEST_ROUTER_CONFIG,
        persistence: fakeDb.port,
        osintTool: vi.fn(async (): Promise<OsintPhishingResult> => ({
          target: "example.org",
          normalizedDomain: "example.org",
          etldPlusOne: "example.org",
          subdomain: null,
          isPublicSuffixValid: true,
          blockedBySsrfGuard: false,
          dns: { a: ["93.184.216.34"], aaaa: [], mx: [], txt: [] },
          rdap: null,
          typosquatting: {
            isSuspected: false,
            matchedBrand: null,
            editDistance: null,
            signals: [],
          },
          riskScore: 10,
          verdict: "benign",
          warnings: [],
        })),
        modelSynthesizer: vi.fn(async (): Promise<TriageResult> => ({
          riskScore: 10,
          severity: "low",
          verdict: "benign",
          summary: "No phishing indicators found for example.org.",
          recommendedActions: [],
          requiresHumanApproval: false,
        })),
      },
    );

    expect(output.effectiveClassification).toBe("public_ioc");
    expect(output.routedProvider).toBe("gemini");
    expect(output.approvalId).toBeNull();
    expect(output.triageResult.verdict).toBe("benign");
    expect(fakeDb.approvals).toHaveLength(0);
    expect(fakeDb.incidentUpdates).toHaveLength(1);
    expect(fakeDb.audits).toHaveLength(1);
    expect(fakeDb.audits[0]).toMatchObject({
      actorType: "agent",
      dataClassification: "public_ioc",
      modelProvider: "gemini",
    });
  });

  it("triggers HITL pending approval and sets awaiting_approval on high-risk triage", async () => {
    const fakeDb = createFakePersistence();

    const output = await runSecurityTriageWorkflow(
      {
        incidentId: "11111111-1111-4111-8111-111111111111",
        title: "Phishing lookalike targeting institutional portal",
        description: "Employee received spoofed login link g00gle-verify.xyz",
        module: "osint_phishing",
        declaredClassification: "public_ioc",
        iocs: [{ iocType: "domain", value: "g00gle-verify.xyz" }],
        protectedBrands: ["google.com"],
      },
      {
        routerConfig: TEST_ROUTER_CONFIG,
        persistence: fakeDb.port,
        osintTool: vi.fn(async (): Promise<OsintPhishingResult> => ({
          target: "g00gle-verify.xyz",
          normalizedDomain: "g00gle-verify.xyz",
          etldPlusOne: "g00gle-verify.xyz",
          subdomain: null,
          isPublicSuffixValid: true,
          blockedBySsrfGuard: false,
          dns: { a: ["203.0.113.10"], aaaa: [], mx: [], txt: [] },
          rdap: null,
          typosquatting: {
            isSuspected: true,
            matchedBrand: "google.com",
            editDistance: 0,
            signals: ["homoglyph_substitution:google.com"],
          },
          riskScore: 80,
          verdict: "malicious",
          warnings: ["Suspected typosquatting targeting google.com"],
        })),
        modelSynthesizer: vi.fn(async (): Promise<TriageResult> => ({
          riskScore: 88,
          severity: "high",
          verdict: "malicious",
          summary: "Active phishing domain impersonating google.com.",
          recommendedActions: [
            {
              actionType: "block_domain",
              summary: "Block domain on institutional DNS RPZ",
              requiresApproval: true,
              targetResource: "g00gle-verify.xyz",
            },
          ],
          requiresHumanApproval: true,
        })),
      },
    );

    expect(output.approvalId).toBe("33333333-3333-4333-8333-333333333333");
    expect(fakeDb.approvals).toHaveLength(1);
    expect(fakeDb.incidentUpdates[0]).toMatchObject({
      status: "awaiting_approval",
    });
    expect(fakeDb.audits).toHaveLength(1);
  });

  it("auto-escalates RFC1918 payloads to internal_sensitive local Ollama and logs escalation in audit_logs", async () => {
    const fakeDb = createFakePersistence();

    const output = await runSecurityTriageWorkflow(
      {
        incidentId: "11111111-1111-4111-8111-111111111111",
        title: "Server SSH hardening audit",
        description: "Host 10.10.20.55 requires CIS Linux and SSH hardening review",
        module: "hardening",
        declaredClassification: "public_ioc",
        iocs: [{ iocType: "ip", value: "10.10.20.55" }],
      },
      {
        routerConfig: TEST_ROUTER_CONFIG,
        persistence: fakeDb.port,
        modelSynthesizer: vi.fn(async (): Promise<TriageResult> => ({
          riskScore: 65,
          severity: "medium",
          verdict: "suspicious",
          summary: "Internal lateral reconnaissance detected.",
          recommendedActions: [],
          requiresHumanApproval: false,
        })),
      },
    );

    expect(output.effectiveClassification).toBe("internal_sensitive");
    expect(output.escalatedFromPublic).toBe(true);
    expect(output.routedProvider).toBe("ollama");
    expect(fakeDb.audits[0]).toMatchObject({
      dataClassification: "internal_sensitive",
      modelProvider: "ollama",
      metadata: expect.objectContaining({
        escalatedFromPublic: true,
      }),
    });
  });
});
