import crypto from "node:crypto";
import { generateText } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import {
  createLanguageModelForTarget,
  executeWithHybridRouter,
  loadHybridRouterConfigFromEnv,
} from "@/lib/ai/hybrid-router";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { createChildLogger } from "@/lib/logger";
import { classifyScriptGenerationRequest } from "@/lib/tools/os-hardening-scripts";
import { internalErrorResponse, rateLimitedResponse } from "@/lib/http/api-responses";
import { readJsonBody } from "@/lib/http/read-json-body";
import { scriptGenerationRateLimiter } from "@/lib/tools/web-rate-limiter";

export const runtime = "nodejs";

const routeLogger = createChildLogger({
  route: "/api/modules/os-hardening/generate-script",
});

const GenerateScriptRequestSchema = z.object({
  osFamily: z.enum(["windows", "linux"]).default("windows"),
  deviceRole: z.string().trim().min(2).max(120).default("Laptop Kerja Pegawai"),
  hostname: z.string().trim().max(120).optional(),
  customNeed: z
    .string()
    .trim()
    .min(5, "Tuliskan kebutuhan pengamanan PC minimal 5 karakter.")
    .max(1500),
  failedControls: z
    .array(
      z.object({
        controlId: z.string().max(40),
        title: z.string().max(200),
        remediationCommand: z.string().max(400).optional(),
      }),
    )
    .max(20)
    .optional()
    .default([]),
});

export interface GeneratedHardeningScript {
  title: string;
  summary: string;
  warnings: string[];
  manualSteps: string[];
  scriptFileName: string;
  language: "powershell" | "bash";
  scriptContent: string;
  provider: string;
  modelName: string;
  fallbackUsed: boolean;
}

function buildDeterministicFallbackScript(
  input: z.infer<typeof GenerateScriptRequestSchema>,
): GeneratedHardeningScript {
  const safeHost =
    (input.hostname || input.deviceRole)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "pc-pegawai";

  const isWin = input.osFamily === "windows";
  const ext = isWin ? "ps1" : "sh";

  const commandLines: string[] = [];
  if (input.failedControls.length > 0) {
    for (const ctrl of input.failedControls) {
      if (ctrl.remediationCommand) {
        commandLines.push(`# [${ctrl.controlId}] ${ctrl.title}`);
        commandLines.push(ctrl.remediationCommand);
        commandLines.push("");
      }
    }
  }

  if (commandLines.length === 0) {
    if (isWin) {
      commandLines.push(
        "# 1. Aktifkan Windows Firewall seluruh profil",
        "Set-NetFirewallProfile -Profile Domain,Private,Public -Enabled True",
        "",
        "# 2. Aktifkan Microsoft Defender Real-Time & Blokir PUA",
        "Set-MpPreference -DisableRealtimeMonitoring $false",
        "Set-MpPreference -PUAProtection Enabled",
        "",
        "# 3. Nonaktifkan protokol SMBv1 (Anti-Ransomware)",
        "Set-SmbServerConfiguration -EnableSMB1Protocol $false -Force",
        "",
        "# 4. Nonaktifkan LLMNR di jaringan lokal",
        "New-Item -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -Force | Out-Null",
        "Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -Name 'EnableMulticast' -Type DWord -Value 0",
      );
    } else {
      commandLines.push(
        "# 1. Aktifkan Host Firewall UFW",
        "ufw default deny incoming && ufw default allow outgoing && ufw allow OpenSSH && ufw --force enable",
        "",
        "# 2. Hardening Kernel Sysctl dasar",
        "sysctl -w net.ipv4.tcp_syncookies=1",
        "sysctl -w kernel.randomize_va_space=2",
      );
    }
  }

  const header = isWin
    ? [
        `# GUARDIANS Custom OS Hardening Script (${input.deviceRole})`,
        `# Kebutuhan: ${input.customNeed.replace(/[\r\n]+/g, " ")}`,
        `# Jalankan melalui PowerShell (Run as Administrator) setelah tinjauan/HITL.`,
        "$ErrorActionPreference = 'Stop'",
        "",
      ]
    : [
        "#!/usr/bin/env bash",
        `# GUARDIANS Custom OS Hardening Script (${input.deviceRole})`,
        `# Kebutuhan: ${input.customNeed.replace(/[\r\n]+/g, " ")}`,
        `# Jalankan melalui sudo/root setelah tinjauan/HITL.`,
        "set -euo pipefail",
        "",
      ];

  return {
    title: `Skrip Hardening ${input.deviceRole} (${input.osFamily.toUpperCase()})`,
    summary: `Skrip dibuat secara deterministik untuk kebutuhan: "${input.customNeed}". Mencakup ${Math.max(1, input.failedControls.length)} prioritas pengamanan tanpa menghapus data pengguna.`,
    warnings: [
      "Tinjau setiap baris perintah sebelum dijalankan di perangkat kerja.",
      isWin
        ? "Jalankan PowerShell sebagai Administrator; beberapa fitur seperti Memory Integrity memerlukan restart."
        : "Pastikan sesi SSH Key sudah diuji sebelum mematikan PasswordAuthentication.",
    ],
    manualSteps: isWin
      ? [
          "Buka Windows Security -> App & browser control -> aktifkan Reputation-based protection (PUA).",
          "Buka Windows Security -> Device security -> Core isolation -> aktifkan Memory integrity.",
          "Pastikan Windows Firewall aktif pada jaringan Public/Wi-Fi luar kantor.",
        ]
      : [
          "Verifikasi status firewall menggunakan `sudo ufw status`.",
          "Pastikan backup `/etc/ssh/sshd_config` sudah dibuat sebelum reload SSH.",
        ],
    scriptFileName: `guardians-hardening-${safeHost}.${ext}`,
    language: isWin ? "powershell" : "bash",
    scriptContent: [...header, ...commandLines].join("\n"),
    provider: "deterministic_fallback",
    modelName: "rule-engine",
    fallbackUsed: true,
  };
}

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const sessionCheck = await getCurrentAnalystSession();

  if (sessionCheck.status === "unauthenticated") {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sesi tidak ditemukan.", requestId } },
      { status: 401 },
    );
  }
  if (sessionCheck.status === "inactive") {
    return NextResponse.json(
      { error: { code: "ACCOUNT_INACTIVE", message: sessionCheck.message, requestId } },
      { status: 403 },
    );
  }

  const rate = scriptGenerationRateLimiter.check(`generate-script:${sessionCheck.session.userId}`);
  if (!rate.allowed) return rateLimitedResponse(requestId, rate);

  try {
    const body = await readJsonBody(request, requestId);
    if (!body.ok) return body.response;
    const rawBody: unknown = body.value;
    const parsed = GenerateScriptRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              parsed.error.issues[0]?.message ?? "Permintaan pembuatan skrip tidak valid.",
            requestId,
          },
        },
        { status: 422 },
      );
    }

    const input = parsed.data;
    const isWin = input.osFamily === "windows";
    let generated: GeneratedHardeningScript;

    try {
      const routerConfig = loadHybridRouterConfigFromEnv();
      const promptPayload = JSON.stringify({
        osFamily: input.osFamily,
        deviceRole: input.deviceRole,
        hostname: input.hostname ?? null,
        customNeed: input.customNeed,
        failedControlsFromScan: input.failedControls,
      });

      const outcome = await executeWithHybridRouter(
        {
          declaredClassification: classifyScriptGenerationRequest(input),
          contentToInspect: promptPayload,
          runWithTarget: async (target) => {
            const model = createLanguageModelForTarget(target, routerConfig);
            const { text } = await generateText({
              model,
              maxTokens: 1100,
              temperature: 0.2,
              system: [
                "Anda adalah Arsitek Keamanan OS Senior GUARDIANS.",
                `Tugas Anda: membuat skrip OS Hardening yang AMAN, SPESIFIK, dan TIDAK DESTRUKTIF dalam bahasa ${isWin ? "Windows PowerShell (.ps1)" : "Linux Bash (.sh)"} sesuai kebutuhan PC pengguna.`,
                "DILARANG KERAS menyertakan perintah berbahaya/destruktif (format disk, hapus file user, mematikan jaringan total, atau download payload eksternal).",
                "Balas KETAT dalam format JSON valid tanpa markdown fence tambahan:",
                '{"title":"Judul singkat","summary":"2 kalimat penjelasan Bahasa Indonesia mudah dipahami pegawai/pimpinan","warnings":["peringatan 1","peringatan 2"],"manualSteps":["langkah klik manual 1","langkah klik manual 2","langkah klik manual 3"],"scriptContent":"isi skrip lengkap dengan komentar penjelasan Bahasa Indonesia"}',
              ].join("\n"),
              prompt: `Buatkan paket skrip hardening untuk spesifikasi berikut:\n${promptPayload}`,
            });
            return text;
          },
        },
        routerConfig,
      );

      const jsonMatch = outcome.value.trim().match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("AI response did not contain JSON object");
      }
      const aiObj = JSON.parse(jsonMatch[0]) as {
        title?: string;
        summary?: string;
        warnings?: string[];
        manualSteps?: string[];
        scriptContent?: string;
      };

      if (!aiObj.scriptContent || aiObj.scriptContent.trim().length < 20) {
        throw new Error("AI script content empty");
      }

      const safeHost =
        (input.hostname || input.deviceRole)
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 32) || "pc-pegawai";

      generated = {
        title: aiObj.title?.trim() || `Skrip Hardening ${input.deviceRole}`,
        summary:
          aiObj.summary?.trim() ||
          `Skrip hardening khusus ${input.deviceRole} berdasarkan kebutuhan yang diminta.`,
        warnings: Array.isArray(aiObj.warnings)
          ? aiObj.warnings.slice(0, 4).map(String)
          : ["Tinjau skrip terlebih dahulu dan ajukan persetujuan HITL sebelum eksekusi."],
        manualSteps: Array.isArray(aiObj.manualSteps)
          ? aiObj.manualSteps.slice(0, 5).map(String)
          : [],
        scriptFileName: `guardians-ai-${safeHost}.${isWin ? "ps1" : "sh"}`,
        language: isWin ? "powershell" : "bash",
        scriptContent: aiObj.scriptContent.trim(),
        provider: outcome.routedTarget.provider,
        modelName: outcome.routedTarget.modelName,
        fallbackUsed: outcome.fallbackUsed,
      };
    } catch (aiErr) {
      routeLogger.warn(
        {
          requestId,
          errorMessage: aiErr instanceof Error ? aiErr.message : String(aiErr),
        },
        "AI script generation fell back to deterministic builder",
      );
      generated = buildDeterministicFallbackScript(input);
    }

    try {
      const repo = getSocWorkspaceRepository();
      await repo.appendAuditLog({
        incidentId: null,
        actorId: sessionCheck.session.userId,
        actorType: "user",
        action: "os_hardening_ai_script_generated",
        resourceType: "os_hardening",
        resourceId: input.hostname ?? input.deviceRole,
        dataClassification: "internal_sensitive",
        modelProvider: generated.provider,
        modelName: generated.modelName,
        metadata: {
          osFamily: input.osFamily,
          deviceRole: input.deviceRole,
          failedControlsCount: input.failedControls.length,
          fallbackUsed: generated.fallbackUsed,
        },
      });
    } catch {
      // Do not fail script delivery if audit log write encounters transient issue.
    }

    return NextResponse.json({ requestId, data: generated }, { status: 200 });
  } catch (error) {
    return internalErrorResponse(requestId, error, {
      route: "/api/modules/os-hardening/generate-script",
      publicMessage: "Gagal membuat skrip hardening AI. Coba lagi.",
    });
  }
}
