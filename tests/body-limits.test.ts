import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  DEFAULT_API_BODY_LIMIT_BYTES,
  MALWARE_UPLOAD_LIMIT_BYTES,
  apiBodyLimit,
  checkRequestBodyHeaders,
  readLimitedBody,
} from "@/lib/http/body-limits";
import { readJsonBody } from "@/lib/http/read-json-body";
import { MAX_MALWARE_UPLOAD_BYTES } from "@/lib/tools/malware-scan";

const MIB = 1024 * 1024;

/** A body that arrives in chunks with no Content-Length, like a chunked upload. */
function chunkedStream(totalBytes: number, chunkBytes = 64 * 1024) {
  let sent = 0;
  const pulled = { bytes: 0 };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= totalBytes) return controller.close();
      const size = Math.min(chunkBytes, totalBytes - sent);
      sent += size;
      pulled.bytes = sent;
      controller.enqueue(new Uint8Array(size));
    },
  });
  return { stream, pulled };
}

describe("API body limits per path", () => {
  it("allows 25 MiB uploads plus multipart overhead on the malware route and 1 MiB elsewhere", () => {
    expect(MAX_MALWARE_UPLOAD_BYTES).toBe(MALWARE_UPLOAD_LIMIT_BYTES);
    expect(apiBodyLimit("/api/modules/malware")).toBe(26 * MIB);
    expect(apiBodyLimit("/api/email/report")).toBe(8 * MIB);
    expect(apiBodyLimit("/api/auth/login")).toBe(DEFAULT_API_BODY_LIMIT_BYTES);
    expect(DEFAULT_API_BODY_LIMIT_BYTES).toBe(MIB);
  });

  it("refuses a declared length over the limit with 413", () => {
    expect(checkRequestBodyHeaders({ method: "POST", pathname: "/api/auth/login", contentLength: String(MIB + 1), transferEncoding: null }))
      .toMatchObject({ status: 413, code: "PAYLOAD_TOO_LARGE" });
    expect(checkRequestBodyHeaders({ method: "POST", pathname: "/api/modules/malware", contentLength: String(20 * MIB), transferEncoding: null })).toBeNull();
  });

  it("refuses a chunked body without Content-Length with 411", () => {
    expect(checkRequestBodyHeaders({ method: "POST", pathname: "/api/modules/malware", contentLength: null, transferEncoding: "chunked" }))
      .toMatchObject({ status: 411, code: "LENGTH_REQUIRED" });
  });

  it("ignores requests without a body, and paths outside the API", () => {
    expect(checkRequestBodyHeaders({ method: "GET", pathname: "/api/audit-logs", contentLength: null, transferEncoding: "chunked" })).toBeNull();
    expect(checkRequestBodyHeaders({ method: "POST", pathname: "/api/auth/logout", contentLength: "0", transferEncoding: null })).toBeNull();
    expect(checkRequestBodyHeaders({ method: "POST", pathname: "/dashboard", contentLength: String(5 * MIB), transferEncoding: null })).toBeNull();
  });
});

describe("middleware", () => {
  it("answers oversized and chunked API requests before any route reads the body", async () => {
    const { middleware } = await import("@/middleware");
    const big = middleware(new NextRequest("http://localhost/api/auth/register", { method: "POST", headers: { "content-length": String(2 * MIB) } }));
    expect(big.status).toBe(413);
    expect((await big.json()).error.code).toBe("PAYLOAD_TOO_LARGE");
    const chunked = middleware(new NextRequest("http://localhost/api/modules/malware", { method: "POST", headers: { "transfer-encoding": "chunked" } }));
    expect(chunked.status).toBe(411);
    const fine = middleware(new NextRequest("http://localhost/api/auth/login", { method: "POST", headers: { "content-length": "64" } }));
    expect(fine.status).toBe(200);
  });
});

describe("readLimitedBody", () => {
  it("stops reading once a stream with no length passes the limit", async () => {
    const { stream, pulled } = chunkedStream(5 * MIB);
    const request = new Request("http://localhost/api/x", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    const result = await readLimitedBody(request, MIB);
    expect(result).toEqual({ ok: false, reason: "too_large" });
    expect(pulled.bytes).toBeLessThan(2 * MIB);
  });

  it("returns the bytes of a body within the limit", async () => {
    const result = await readLimitedBody(new Request("http://localhost/api/x", { method: "POST", body: "halo" }), MIB);
    expect(result.ok && new TextDecoder().decode(result.bytes)).toBe("halo");
  });

  it("refuses a declared length over the limit without reading", async () => {
    const request = new Request("http://localhost/api/x", { method: "POST", body: "x", headers: { "content-length": String(MIB + 1) } });
    expect(await readLimitedBody(request, MIB)).toEqual({ ok: false, reason: "too_large" });
  });
});

describe("readJsonBody", () => {
  it("answers 413 for JSON over 1 MiB and still parses normal JSON", async () => {
    const { stream } = chunkedStream(2 * MIB);
    const tooBig = await readJsonBody(new Request("http://localhost/api/x", { method: "POST", body: stream, duplex: "half" } as RequestInit), "req_1");
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.response.status).toBe(413);
    const fine = await readJsonBody(new Request("http://localhost/api/x", { method: "POST", body: '{"a":1}' }), "req_2");
    expect(fine).toEqual({ ok: true, value: { a: 1 } });
  });
});

describe("malware upload route", () => {
  it("answers 413 for a chunked upload over the limit and never scans it", async () => {
    vi.resetModules();
    const scan = vi.fn();
    vi.doMock("@/lib/auth/session", () => ({
      getCurrentAnalystSession: async () => ({ status: "authenticated", session: { userId: "u1", role: "soc_analyst", mfa: { level: "aal2", enrolled: true }, adminPendingMfa: false, isSimulation: true } }),
    }));
    vi.doMock("@/lib/tools/malware-scan", async (importOriginal) => ({
      ...(await importOriginal<typeof import("@/lib/tools/malware-scan")>()),
      runMalwareFileBufferScan: scan,
    }));
    const { POST } = await import("@/app/api/modules/malware/route");
    const { stream, pulled } = chunkedStream(27 * MIB, 256 * 1024);
    const response = await POST(new Request("http://localhost/api/modules/malware", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x" },
      body: stream,
      duplex: "half",
    } as RequestInit));
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("PAYLOAD_TOO_LARGE");
    expect(scan).not.toHaveBeenCalled();
    expect(pulled.bytes).toBeLessThan(27 * MIB);
    vi.doUnmock("@/lib/auth/session");
    vi.doUnmock("@/lib/tools/malware-scan");
  });

  it("still parses a normal upload read through the byte cap", async () => {
    vi.resetModules();
    const scan = vi.fn(async ({ fileName, buffer }: { fileName: string; buffer: Buffer }) => ({
      sha256: "b".repeat(64), fileName, verdict: "benign", riskScore: 0, staticSignals: [`${buffer.length} byte`], binaryInspection: null,
      malwareBazaar: { found: false }, virusTotal: { found: false, malicious: 0 }, sourcesUsed: [], sourcesSkipped: [],
    }));
    vi.doMock("@/lib/auth/session", () => ({
      getCurrentAnalystSession: async () => ({ status: "authenticated", session: { userId: "u1", role: "soc_analyst", mfa: { level: "aal2", enrolled: true }, adminPendingMfa: false, isSimulation: true } }),
    }));
    vi.doMock("@/lib/tools/malware-scan", async (importOriginal) => ({
      ...(await importOriginal<typeof import("@/lib/tools/malware-scan")>()),
      runMalwareFileBufferScan: scan,
    }));
    vi.doMock("@/lib/ai/scan-summarizer", () => ({ summarizeScanReportWithAi: async () => ({ summary: "ok", recommendedActions: [], provider: "deterministic_fallback", modelName: "rule-engine", fallbackUsed: true }) }));
    vi.doMock("@/features/soc-workspace/scan-history", () => ({ recordCompletedScanJob: async () => ({ id: "h1" }) }));
    vi.doMock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: async () => undefined }) }));
    const { POST } = await import("@/app/api/modules/malware/route");
    const form = new FormData();
    form.append("file", new File([new Uint8Array(1234)], "sampel.bin"));
    form.append("allowExternalHashLookup", "false");
    const response = await POST(new Request("http://localhost/api/modules/malware", { method: "POST", body: form }));
    expect(response.status).toBe(200);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(scan.mock.calls[0]![0]).toMatchObject({ fileName: "sampel.bin", allowExternalHashLookup: false });
    expect(scan.mock.calls[0]![0].buffer.length).toBe(1234);
    for (const name of ["@/lib/auth/session", "@/lib/tools/malware-scan", "@/lib/ai/scan-summarizer", "@/features/soc-workspace/scan-history", "@/features/soc-workspace/repository"]) vi.doUnmock(name);
  });
});
