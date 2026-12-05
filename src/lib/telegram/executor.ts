import type { AnalystRole } from "@/lib/db/database.types";
import { executeTool } from "@/lib/mcp/policy";
import type { ToolContext } from "@/lib/mcp/registry";
import { findTool } from "@/lib/mcp/server";
import { incidentCode, type FeatureId } from "./catalog";
import type { IdentityReport } from "@/features/identity-osint/types";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { runIdentityAnalysis } from "@/lib/tools/identity-analysis";
import type { IdentityInput } from "./identity";

/**
 * Telegram identity OSINT: same pipeline as the web route. Paid Instagram/X providers and the AI
 * narrative are off in chat to bound cost and time; the deterministic trust score still runs.
 */
export async function runTelegramIdentity(input: IdentityInput, userId: string, signal: AbortSignal): Promise<IdentityReport> {
  const report = await runIdentityAnalysis({ ...input, includeAi: false, includeSocialProviders: false }, { signal, userScannerPivot: false });
  try {
    // Like the web route: record the activity, never the queried name, email, phone or results.
    await getSocWorkspaceRepository().appendAuditLog({ actorId: userId, actorType: "user", action: "identity_osint_lookup", resourceType: "identity_lookup",
      resourceId: `tg_${crypto.randomUUID()}`, dataClassification: "internal_sensitive", modelProvider: null, modelName: null,
      metadata: { channel: "telegram", kind: report.kind, combinedInputs: report.combined?.inputs.map(i => i.kind) ?? [], combinedCorroborated: report.combined?.corroborated.length ?? 0,
        nodeCount: report.nodes.length, trust: report.trust ? { verdict: report.trust.verdict, score: report.trust.score } : null, abuseHits: report.abuse?.hits.length ?? 0 } });
  } catch { /* audit storage unavailable: the analysis result is still delivered */ }
  return report;
}

/** Who is asking from Telegram. Without a linked analyst role, the chat acts as a regular SOC analyst. */
export interface TelegramActor { userId: string; role: AnalystRole }

/**
 * Telegram features run through the same GUARDIAN MCP tools as the voice assistant and external MCP
 * clients (one execution path, one policy, one audit trail). Paid providers are refused from Telegram.
 */
export async function executeTelegramFeature(feature: FeatureId, input: string, actor: TelegramActor = { userId: "telegram", role: "soc_analyst" }): Promise<string> {
  const ctx: ToolContext = { userId: actor.userId, role: actor.role, entry: "telegram" };
  const run = async (name: string, args: Record<string, unknown>) => {
    const tool = findTool(name);
    if (!tool) return "Fitur belum dikenali.";
    const outcome = await executeTool(tool, args, ctx);
    return outcome.status === "ok" ? outcome.text ?? outcome.spoken : outcome.spoken;
  };
  try {
    const value = input.trim();
    switch (feature) {
      case "overview": return await run("soc_overview", {});
      case "incidents": {
        const code = incidentCode.exec(value)?.[0];
        if (code) return await run("incidents_get", { code });
        const list = await run("incidents_list", { search: value ? value.slice(0, 100) : null, limit: 5 });
        return `${list}\n\nKirim kode insiden (mis. INC-2026-001) untuk detail, atau kata kunci untuk mencari.`;
      }
      case "approvals": return await run("approvals_list", { status: "pending" });
      case "audit": return await run("audit_logs_search", { search: null, limit: 5 });
      case "osint": return await run("osint_domain_lookup", { target: value });
      case "osint_identity": return "Kirim username, atau gabungkan dengan email dan/atau nomor telepon, melalui menu OSINT Akun Media Sosial, Email, Nomor Telepon.";
      case "phishing": return await run("phishing_analyze", { url: value });
      case "malware":
        if (!/^[a-fA-F0-9]{64}$/.test(value)) return "Masukkan SHA-256 tepat 64 karakter heksadesimal.";
        return await run("malware_hash_lookup", { sha256: value });
      case "web": return await run("web_security_scan", { url: value });
      case "hardening":
        if (value.length < 10) return "Tempelkan snapshot konfigurasi minimal 10 karakter, misalnya isi sshd_config atau konfigurasi server.";
        return await run("os_hardening_audit", { config_snapshot: value, hostname: "telegram-target" });
      default: return "Fitur belum dikenali.";
    }
  } catch {
    // Never echo internal error text (paths, upstream responses, stack details) back into the chat.
    return "Tindakan gagal diproses. Periksa format input lalu coba lagi, atau gunakan aplikasi web untuk detail.";
  }
}
