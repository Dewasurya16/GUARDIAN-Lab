import { runMalwareHashScan } from "@/lib/tools/malware-scan";
import { runOsHardeningAudit } from "@/lib/tools/os-hardening";
import {
  analyzeOsintPhishing,
  applyExternalThreatIntelToAnalysis,
} from "@/lib/tools/osint-phishing";
import { enrichOsintWithThreatApis } from "@/lib/tools/threat-intel-enrichment";
import { runWebSecurityScan } from "@/lib/tools/web-security";
import type { ScanJobPayload } from "@/workers/queues";

export async function executeSecurityScanJob(
  payload: ScanJobPayload,
): Promise<Record<string, unknown>> {
  switch (payload.module) {
    case "osint_phishing": {
      const baseOsint = await analyzeOsintPhishing({
        target: payload.target,
        protectedBrands: payload.protectedBrands,
      });
      const externalIntel =
        !baseOsint.blockedBySsrfGuard && baseOsint.normalizedDomain
          ? await enrichOsintWithThreatApis(
              baseOsint.normalizedDomain,
              /^\d{1,3}(\.\d{1,3}){3}$/.test(baseOsint.normalizedDomain),
            )
          : null;
      const osint = applyExternalThreatIntelToAnalysis(baseOsint, externalIntel);
      return {
        module: "osint_phishing",
        osint,
        externalIntel,
      };
    }

    case "malware_scan": {
      const report = await runMalwareHashScan({
        sha256: payload.sha256,
        fileName: payload.fileName,
        fileSizeBytes: payload.fileSizeBytes,
        mimeType: payload.mimeType,
        allowExternalHashLookup: payload.allowExternalHashLookup,
      });
      return {
        module: "malware_scan",
        report,
      };
    }

    case "web_security": {
      const report = await runWebSecurityScan({
        targetUrl: payload.targetUrl,
        mode: payload.mode,
      });
      return {
        module: "web_security",
        report,
      };
    }

    case "os_hardening": {
      const report = await runOsHardeningAudit({
        osFamily: payload.osFamily,
        hostname: payload.hostname,
        osVersion: payload.osVersion,
        configSnapshot: payload.configSnapshot,
        packages: payload.packages,
      });
      return {
        module: "os_hardening",
        report,
      };
    }

    case "network_anomaly": {
      return {
        module: "network_anomaly",
        status: "deprecated_use_os_hardening",
        siemProvider: payload.siemProvider,
      };
    }
  }
}
