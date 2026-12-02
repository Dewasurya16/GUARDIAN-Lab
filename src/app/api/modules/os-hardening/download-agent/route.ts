import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { generateReadOnlyCollectorScript } from "@/lib/tools/os-hardening-scripts";

export const runtime = "nodejs";

function resolveWindowsExePath(): string {
  return path.resolve(
    process.cwd(),
    "agents",
    "windows",
    "bin",
    "Guardians-OS-Scanner.exe",
  );
}

export async function GET(request: Request) {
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

  const url = new URL(request.url);
  const target = url.searchParams.get("target") ?? "windows-exe";

  if (target === "metadata") {
    const exePath = resolveWindowsExePath();
    if (!fs.existsSync(exePath)) {
      return NextResponse.json(
        { requestId, data: { available: false, sha256: null, sizeBytes: 0 } },
        { status: 200 },
      );
    }
    const bytes = fs.readFileSync(exePath);
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    return NextResponse.json(
      {
        requestId,
        data: {
          available: true,
          fileName: "Guardians-OS-Scanner.exe",
          version: "1.1",
          sha256,
          sizeBytes: bytes.byteLength,
        },
      },
      { status: 200 },
    );
  }

  if (target === "windows-exe") {
    const exePath = resolveWindowsExePath();
    if (!fs.existsSync(exePath)) {
      return NextResponse.json(
        {
          error: {
            code: "AGENT_BINARY_MISSING",
            message:
              "Binary Guardians-OS-Scanner.exe belum tersedia di server. Gunakan skrip PowerShell (.ps1).",
            requestId,
          },
        },
        { status: 404 },
      );
    }

    const bytes = fs.readFileSync(exePath);
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": 'attachment; filename="Guardians-OS-Scanner.exe"',
        "Content-Length": String(bytes.byteLength),
        "X-Content-SHA256": sha256,
        "Cache-Control": "no-store",
      },
    });
  }

  if (target === "windows-source") {
    const srcPath = path.resolve(
      process.cwd(),
      "agents",
      "windows",
      "GuardiansScanner.cs",
    );
    if (!fs.existsSync(srcPath)) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Kode sumber scanner tidak ditemukan.", requestId } },
        { status: 404 },
      );
    }
    const text = fs.readFileSync(srcPath, "utf8");
    return new NextResponse(text, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": 'attachment; filename="GuardiansScanner.cs"',
        "Cache-Control": "no-store",
      },
    });
  }

  if (target === "windows-ps1" || target === "linux-sh") {
    const osFamily = target === "windows-ps1" ? "windows" : "linux";
    const bundle = generateReadOnlyCollectorScript(osFamily, "workstation");
    return new NextResponse(bundle.fullScript, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${bundle.fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json(
    {
      error: {
        code: "INVALID_TARGET",
        message:
          "Target unduhan harus metadata, windows-exe, windows-source, windows-ps1, atau linux-sh.",
        requestId,
      },
    },
    { status: 400 },
  );
}
