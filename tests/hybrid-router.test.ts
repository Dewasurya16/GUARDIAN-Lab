import { describe, expect, it, vi } from "vitest";
import {
  HybridRouterError,
  classifyAndResolveRoute,
  detectSensitiveIndicators,
  executeWithHybridRouter,
  type HybridRouterConfig,
} from "@/lib/ai/hybrid-router";

const BASE_ROUTER_CONFIG: HybridRouterConfig = {
  ollamaBaseUrl: "http://127.0.0.1:11434/v1",
  ollamaModel: "qwen2.5:14b",
  cloudProvider: "gemini",
  geminiApiKey: "test-gemini-key",
  geminiModel: "gemini-2.0-flash",
  groqApiKey: "test-groq-key",
  groqModel: "llama-3.3-70b-versatile",
  internalDomains: ["instansi.go.id", "soc.internal"],
};

describe("Data Classification & RFC1918 Guard (src/lib/ai/hybrid-router.ts)", () => {
  it("detects RFC1918, CGNAT, loopback, link-local, IPv6 ULA, and internal domains", () => {
    const sample =
      "Alert from 10.20.30.40, 172.16.5.9, 192.168.1.100, 100.64.0.12, 127.0.0.1, 169.254.169.254, fd12:3456::1, fe80::1, ::1, host portal.instansi.go.id and db.corp";

    const report = detectSensitiveIndicators(sample, ["instansi.go.id"]);

    expect(report.hasSensitiveData).toBe(true);
    expect(report.privateIps).toEqual(
      expect.arrayContaining([
        "10.20.30.40",
        "172.16.5.9",
        "192.168.1.100",
        "100.64.0.12",
        "127.0.0.1",
        "169.254.169.254",
        "fd12:3456::1",
        "fe80::1",
        "::1",
      ]),
    );
    expect(report.internalDomains).toEqual(
      expect.arrayContaining(["portal.instansi.go.id", "db.corp"]),
    );
  });

  it("does not flag public IPs or public external domains", () => {
    const report = detectSensitiveIndicators(
      "Investigate 8.8.8.8, 172.32.10.5, and suspicious domain login-verify-bank.xyz",
      ["instansi.go.id"],
    );

    expect(report.hasSensitiveData).toBe(false);
    expect(report.privateIps).toEqual([]);
    expect(report.internalDomains).toEqual([]);
  });

  it("auto-escalates public_ioc containing RFC1918 IP to internal_sensitive locked to Ollama", () => {
    const decision = classifyAndResolveRoute(
      {
        declaredClassification: "public_ioc",
        contentToInspect: "Firewall alert: outbound beacon from 192.168.50.14 to 1.1.1.1",
      },
      BASE_ROUTER_CONFIG,
    );

    expect(decision.effectiveClassification).toBe("internal_sensitive");
    expect(decision.escalatedFromPublic).toBe(true);
    expect(decision.primary.provider).toBe("ollama");
    expect(decision.fallback).toBeNull();
  });

  it("routes clean public_ioc to configured cloud provider with Ollama fallback", () => {
    const geminiDecision = classifyAndResolveRoute(
      {
        declaredClassification: "public_ioc",
        contentToInspect: "Analyze domain login-verify-demo.xyz and IP 203.0.113.45",
      },
      BASE_ROUTER_CONFIG,
    );

    expect(geminiDecision.effectiveClassification).toBe("public_ioc");
    expect(geminiDecision.escalatedFromPublic).toBe(false);
    expect(geminiDecision.primary.provider).toBe("gemini");
    expect(geminiDecision.fallback?.provider).toBe("ollama");

    const groqDecision = classifyAndResolveRoute(
      {
        declaredClassification: "public_ioc",
        contentToInspect: "Analyze domain login-verify-demo.xyz",
      },
      { ...BASE_ROUTER_CONFIG, cloudProvider: "groq" },
    );

    expect(groqDecision.primary.provider).toBe("groq");
    expect(groqDecision.fallback?.provider).toBe("ollama");
  });

  it("falls back automatically to local Ollama when cloud execution fails on public_ioc", async () => {
    const invokeTarget = vi.fn(async (target: { provider: string }) => {
      if (target.provider === "gemini") {
        throw new Error("429 Too Many Requests");
      }
      return { verdict: "suspicious" };
    });

    const outcome = await executeWithHybridRouter(
      {
        declaredClassification: "public_ioc",
        contentToInspect: "Check domain suspicious-portal-test.xyz",
        runWithTarget: invokeTarget,
      },
      BASE_ROUTER_CONFIG,
    );

    expect(invokeTarget).toHaveBeenCalledTimes(2);
    expect(outcome.value).toEqual({ verdict: "suspicious" });
    expect(outcome.routedTarget.provider).toBe("ollama");
    expect(outcome.fallbackUsed).toBe(true);
    expect(outcome.fallbackReason).toContain("429 Too Many Requests");
  });

  it("fails closed on internal_sensitive when Ollama is unavailable and never calls cloud", async () => {
    const invokeTarget = vi.fn(async (target: { provider: string }) => {
      if (target.provider === "ollama") {
        throw new Error("ECONNREFUSED 127.0.0.1:11434");
      }
      return { leaked: true };
    });

    await expect(
      executeWithHybridRouter(
        {
          declaredClassification: "internal_sensitive",
          contentToInspect: "Wazuh alert on internal host 10.0.0.5",
          runWithTarget: invokeTarget,
        },
        BASE_ROUTER_CONFIG,
      ),
    ).rejects.toMatchObject({
      name: "HybridRouterError",
      code: "LOCAL_MODEL_UNAVAILABLE",
    } satisfies Partial<HybridRouterError>);

    expect(invokeTarget).toHaveBeenCalledTimes(1);
    expect(invokeTarget.mock.calls[0]?.[0]?.provider).toBe("ollama");
  });

  const CLOUD_ONLY_CONFIG: HybridRouterConfig = {
    ...BASE_ROUTER_CONFIG,
    routingMode: "cloud_only",
    cloudProvider: "groq",
    geminiApiKey: undefined,
    groqApiKey: "test-groq-key",
    openrouterApiKey: "test-openrouter-key",
    openrouterModel: "google/gemini-2.0-flash-001",
  };

  it("routes public_ioc to Groq with OpenRouter failover when AI_ROUTING_MODE=cloud_only", async () => {
    const decision = classifyAndResolveRoute(
      { declaredClassification: "public_ioc", contentToInspect: "Domain evil-login.example flagged by URLhaus" },
      CLOUD_ONLY_CONFIG,
    );

    expect(decision.effectiveClassification).toBe("public_ioc");
    expect(decision.primary.provider).toBe("groq");
    expect(decision.fallback?.provider).toBe("openrouter");

    const invokeTarget = vi.fn(async (target: { provider: string }) => {
      if (target.provider === "groq") {
        throw new Error("Groq rate limit");
      }
      return { verdict: "ok-from-openrouter" };
    });

    const outcome = await executeWithHybridRouter(
      {
        declaredClassification: "public_ioc",
        contentToInspect: "Domain evil-login.example flagged by URLhaus",
        runWithTarget: invokeTarget,
      },
      CLOUD_ONLY_CONFIG,
    );

    expect(invokeTarget).toHaveBeenCalledTimes(2);
    expect(outcome.routedTarget.provider).toBe("openrouter");
    expect(outcome.fallbackUsed).toBe(true);
    expect(outcome.value).toEqual({ verdict: "ok-from-openrouter" });
  });

  it("keeps internal_sensitive payloads on local Ollama even when AI_ROUTING_MODE=cloud_only", async () => {
    const declared = classifyAndResolveRoute(
      { declaredClassification: "internal_sensitive", contentToInspect: "Laporan berkas tanpa indikator jaringan" },
      CLOUD_ONLY_CONFIG,
    );
    expect(declared.primary.provider).toBe("ollama");
    expect(declared.fallback).toBeNull();

    // A public_ioc payload carrying a private address is escalated and kept local too.
    const escalated = classifyAndResolveRoute(
      { declaredClassification: "public_ioc", contentToInspect: "Alert on internal host 10.10.1.25" },
      CLOUD_ONLY_CONFIG,
    );
    expect(escalated.effectiveClassification).toBe("internal_sensitive");
    expect(escalated.primary.provider).toBe("ollama");
    expect(escalated.fallback).toBeNull();

    const invokeTarget = vi.fn<(target: { provider: string }) => Promise<never>>(async () => {
      throw new Error("connect ECONNREFUSED 127.0.0.1:11434");
    });

    await expect(
      executeWithHybridRouter(
        {
          declaredClassification: "internal_sensitive",
          contentToInspect: "Laporan berkas tanpa indikator jaringan",
          runWithTarget: invokeTarget,
        },
        CLOUD_ONLY_CONFIG,
      ),
    ).rejects.toMatchObject({ name: "HybridRouterError", code: "LOCAL_MODEL_UNAVAILABLE" });
    expect(invokeTarget).toHaveBeenCalledTimes(1);
    expect(invokeTarget.mock.calls[0]?.[0]).toMatchObject({ provider: "ollama" });
  });
});
