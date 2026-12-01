import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_JOB_OPTIONS,
  QUEUE_NAMES,
  ScanJobPayloadSchema,
  enqueueSecurityScanJob,
  getQueueNameForModule,
} from "@/workers/queues";

describe("BullMQ Security Queues (src/workers/queues.ts)", () => {
  it("maps every security module to a dedicated BullMQ queue name", () => {
    expect(getQueueNameForModule("osint_phishing")).toBe(QUEUE_NAMES.osint_phishing);
    expect(getQueueNameForModule("malware_scan")).toBe(QUEUE_NAMES.malware_scan);
    expect(getQueueNameForModule("web_security")).toBe(QUEUE_NAMES.web_security);
    expect(getQueueNameForModule("network_anomaly")).toBe(QUEUE_NAMES.network_anomaly);
  });

  it("enforces HITL approvalId when enqueueing authorized_active_scan web jobs", () => {
    expect(() =>
      ScanJobPayloadSchema.parse({
        module: "web_security",
        incidentId: "11111111-1111-4111-8111-111111111111",
        targetUrl: "https://portal.example.org",
        mode: "authorized_active_scan",
        classification: "public_ioc",
      }),
    ).toThrow(/approvalId/i);

    const validActive = ScanJobPayloadSchema.parse({
      module: "web_security",
      incidentId: "11111111-1111-4111-8111-111111111111",
      targetUrl: "https://portal.example.org",
      mode: "authorized_active_scan",
      classification: "public_ioc",
      approvalId: "22222222-2222-4222-8222-222222222222",
    });

    expect(validActive.module).toBe("web_security");
  });

  it("validates malware SHA-256 payload and locks network_anomaly to internal_sensitive", () => {
    expect(() =>
      ScanJobPayloadSchema.parse({
        module: "malware_scan",
        incidentId: "11111111-1111-4111-8111-111111111111",
        sha256: "short-hash",
        fileName: "invoice.pdf.exe",
        fileSizeBytes: 1024,
        quarantineStorageKey: "quarantine/inc-1/file.bin",
        classification: "internal_sensitive",
      }),
    ).toThrow();

    expect(() =>
      ScanJobPayloadSchema.parse({
        module: "network_anomaly",
        incidentId: "11111111-1111-4111-8111-111111111111",
        siemProvider: "wazuh",
        classification: "public_ioc",
        timeRangeStartIso: "2026-12-01T00:00:00.000Z",
        timeRangeEndIso: "2026-12-01T01:00:00.000Z",
      }),
    ).toThrow();
  });

  it("enqueues validated jobs with exponential backoff defaults via queue adapter", async () => {
    const addSpy = vi.fn(async () => ({ id: "bullmq-job-101" }));

    const result = await enqueueSecurityScanJob(
      {
        module: "malware_scan",
        incidentId: "11111111-1111-4111-8111-111111111111",
        sha256: "b".repeat(64),
        fileName: "payload.bin",
        fileSizeBytes: 4096,
        quarantineStorageKey: "quarantine/inc-1/payload.bin",
        classification: "internal_sensitive",
      },
      {
        priority: 2,
        queueResolver: () => ({ add: addSpy }),
      },
    );

    expect(result).toEqual({
      jobId: "bullmq-job-101",
      queueName: QUEUE_NAMES.malware_scan,
      module: "malware_scan",
    });

    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(addSpy).toHaveBeenCalledWith(
      "malware_scan",
      expect.objectContaining({
        module: "malware_scan",
        sha256: "b".repeat(64),
      }),
      expect.objectContaining({
        ...DEFAULT_JOB_OPTIONS,
        priority: 2,
      }),
    );
  });
});
