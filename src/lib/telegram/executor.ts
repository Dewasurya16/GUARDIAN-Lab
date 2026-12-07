import type { AnalystRole } from "@/lib/db/database.types";
import { executeTool } from "@/lib/mcp/policy";
import type { ToolContext } from "@/lib/mcp/registry";
import { findTool } from "@/lib/mcp/server";
import { featurePrompts, type FeatureId } from "./catalog";
import type { IdentityReport } from "@/features/identity-osint/types";
import { listOfficialDomainsForService } from "@/features/qr-phishing/official-domain-store";
import { parseQrContent } from "@/features/qr-phishing/parse-qr-content";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { defaultBreachMode, searchDataBreach } from "@/lib/tools/data-breach-search";
import { runIdentityAnalysis } from "@/lib/tools/identity-analysis";
import { checkQrLink } from "@/lib/tools/qr-link-check";
import { breachText, detectOsSnapshot, phishingArgs, qrContentText, qrLinkText } from "./format";
import type { TelegramIdentityRequest } from "./identity";

/**
 * Telegram identity OSINT: same pipeline as the web route. Paid Instagram/X providers and the AI
 * narrative are off in chat to bound cost and time; the deterministic trust score still runs.
 */
export async function runTelegramIdentity(input: TelegramIdentityRequest, userId: string, signal: AbortSignal): Promise<IdentityReport> {
  const { justification, ...lookup } = input;
  const report: IdentityReport = { ...await runIdentityAnalysis({ ...lookup, includeAi: false, includeSocialProviders: false }, { signal, userScannerPivot: false }), justification };
  try {
    // Like the web route: record the activity, never the queried name, email, phone or results.
    await getSocWorkspaceRepository().appendAuditLog({ actorId: userId, actorType: "user", action: "identity_osint_lookup", resourceType: "identity_lookup",
      resourceId: `tg_${crypto.randomUUID()}`, dataClassification: "internal_sensitive", modelProvider: null, modelName: null,
      metadata: { channel: "telegram", caseRef: justification.caseRef, purpose: justification.purpose, kind: report.kind, combinedInputs: report.combined?.inputs.map(i => i.kind) ?? [], combinedCorroborated: report.combined?.corroborated.length ?? 0,
        nodeCount: report.nodes.length, trust: report.trust ? { verdict: report.trust.verdict, score: report.trust.score } : null, abuseHits: report.abuse?.hits.length ?? 0 } });
  } catch { /* audit storage unavailable: the analysis result is still delivered */ }
  return report;
}

/** Who is asking from Telegram. Without a linked analyst role, the chat acts as a regular SOC analyst. */
export interface TelegramActor { userId: string; role: AnalystRole }
const GUEST: TelegramActor = { userId: "telegram", role: "soc_analyst" };

const FAILED = "Tindakan gagal diproses. Periksa format input lalu coba lagi, atau gunakan aplikasi web untuk detail.";
/** At most this many codes from one picture are checked; each link uses the shared QR limit. */
export const MAX_QR_CODES = 3;

/**
 * Telegram features run through the same GUARDIAN MCP tools as the voice assistant and external MCP
 * clients (one execution path, one policy, one audit trail). Paid providers are refused from Telegram.
 * QR and Data Breach have no MCP tool; they use the same functions as their web routes.
 */
export async function executeTelegramFeature(feature: FeatureId, input: string, actor: TelegramActor = GUEST): Promise<string> {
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
      case "briefing": return await run("soc_ai_briefing", { days: 7 });
      case "audit": return await run("audit_logs_search", { search: null, limit: 5 });
      case "osint_identity": return "Kirim username, atau gabungkan dengan email dan/atau nomor telepon, melalui menu OSINT Identitas.";
      case "phishing":
        if (!value) return featurePrompts.phishing;
        return await run("phishing_analyze", phishingArgs(value));
      case "qr": return await executeTelegramQr([value], actor);
      case "malware":
        if (!/^[a-fA-F0-9]{64}$/.test(value)) return "Masukkan SHA-256 tepat 64 karakter heksadesimal.\n\n" + featurePrompts.malware;
        return await run("malware_hash_lookup", { sha256: value });
      case "web": return await run("web_security_scan", { url: value });
      case "hardening": {
        if (value.length < 10) return "Tempelkan konfigurasi minimal 10 karakter, misalnya isi sshd_config, atau kirim file konfigurasi.";
        const os = detectOsSnapshot(value);
        return await run("os_hardening_audit", { config_snapshot: value, os_family: os.osFamily, hostname: os.hostname ?? "telegram-target", ...(os.osVersion ? { os_version: os.osVersion } : {}) });
      }
      case "breach": return await executeTelegramBreach(value, actor);
      case "ss7": return featurePrompts.ss7;
      default: return "Fitur belum dikenali.";
    }
  } catch {
    // Never echo internal error text (paths, upstream responses, stack details) back into the chat.
    return FAILED;
  }
}

/** Official domains make the look-alike check work like the web module. Without them it still runs. */
async function officialDomains(): Promise<string[]> {
  try { return (await listOfficialDomainsForService()).map(d => d.domain); } catch { return []; }
}

/** QR contents typed in or decoded from a photo. Links are inspected; other payloads (QRIS, Wi-Fi, …) are read locally. */
export async function executeTelegramQr(codes: string[], actor: TelegramActor = GUEST): Promise<string> {
  try {
    const items = codes.map(code => code.trim()).filter(Boolean);
    if (!items.length) return featurePrompts.qr;
    const parts: string[] = [];
    let domains: string[] | null = null;
    for (const code of items.slice(0, MAX_QR_CODES)) {
      const content = parseQrContent(code);
      if (content.kind !== "url") { parts.push(qrContentText(content)); continue; }
      domains ??= await officialDomains();
      const result = await checkQrLink({ url: content.url, userId: actor.userId, role: actor.role, officialDomains: domains, channel: "telegram" });
      parts.push(result.status === "limited"
        ? `Batas pemeriksaan tautan QR tercapai. Coba lagi dalam ${result.rate.retryAfterSeconds} detik.`
        : qrLinkText(result.report));
    }
    const header = items.length > 1 ? `${items.length} kode QR terbaca${items.length > MAX_QR_CODES ? `; ${MAX_QR_CODES} pertama diperiksa` : ""}.\n\n` : "";
    return header + parts.join("\n\n―――\n\n");
  } catch {
    return FAILED;
  }
}

async function executeTelegramBreach(value: string, actor: TelegramActor): Promise<string> {
  const demo = /^(?:demo|contoh)$/i.test(value);
  const result = await searchDataBreach({ domain: value, demo, mode: defaultBreachMode(), userId: actor.userId, role: actor.role, channel: "telegram" });
  if (result.status === "invalid_domain") return "Masukkan domain instansi yang valid, misalnya instansi.go.id (bukan akhiran umum seperti go.id).";
  if (result.status === "limited") return `Maksimal tiga pencarian per 10 menit (dihitung bersama aplikasi web). Coba lagi dalam ${Math.ceil(result.retryAfterSeconds / 60)} menit.`;
  return breachText(result.report);
}
