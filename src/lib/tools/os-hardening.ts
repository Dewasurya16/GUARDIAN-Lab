import { z } from "zod";
import type {
  CisControlFinding,
  OsHardeningReport,
  PackageVulnHit,
} from "@/features/os-hardening/types";

export const OsPackageSchema = z.object({
  name: z.string().trim().min(1).max(128),
  version: z.string().trim().min(1).max(64),
  ecosystem: z.string().trim().min(1).max(64).default("Ubuntu"),
});

export const OsHardeningAuditInputSchema = z.object({
  osFamily: z.enum(["linux", "windows"]).default("linux"),
  hostname: z.string().trim().min(1).max(255).default("server-instansi-01"),
  osVersion: z.string().trim().min(1).max(128).default("Ubuntu 22.04 LTS"),
  configSnapshot: z.string().trim().min(10, "Tempelkan konfigurasi OS minimal 10 karakter.").max(50_000),
  packages: z.array(OsPackageSchema).max(20).default([]),
});

export type OsHardeningAuditInput = z.input<typeof OsHardeningAuditInputSchema>;

export interface OsHardeningDependencies {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function matchConfigValue(snapshot: string, key: string): string | null {
  const regex = new RegExp(`^\\s*${key}\\s*[=:]?\\s*([^\\r\\n#;]+)`, "im");
  const match = snapshot.match(regex);
  return match?.[1]?.trim() ?? null;
}

function evaluateLinuxControls(snapshot: string): CisControlFinding[] {
  const controls: CisControlFinding[] = [];
  const lower = snapshot.toLowerCase();

  // CIS 5.2.10: SSH PermitRootLogin
  const permitRoot = matchConfigValue(snapshot, "PermitRootLogin");
  controls.push({
    controlId: "CIS-LNX-5.2.10",
    title: "Nonaktifkan Login Root Langsung via SSH",
    category: "ssh",
    status:
      permitRoot?.toLowerCase() === "no"
        ? "pass"
        : permitRoot
          ? "fail"
          : "warn",
    severity: "critical",
    evidence: permitRoot
      ? `PermitRootLogin ${permitRoot}`
      : "Directive PermitRootLogin tidak ditemukan dalam snapshot.",
    remediation: "Set `PermitRootLogin no` di `/etc/ssh/sshd_config` lalu reload `sshd`.",
  });

  // CIS 5.2.11: SSH PermitEmptyPasswords
  const emptyPass = matchConfigValue(snapshot, "PermitEmptyPasswords");
  controls.push({
    controlId: "CIS-LNX-5.2.11",
    title: "Larang Password Kosong pada SSH",
    category: "ssh",
    status:
      emptyPass?.toLowerCase() === "no"
        ? "pass"
        : emptyPass?.toLowerCase() === "yes"
          ? "fail"
          : "warn",
    severity: "critical",
    evidence: emptyPass
      ? `PermitEmptyPasswords ${emptyPass}`
      : "Directive PermitEmptyPasswords tidak eksplisit.",
    remediation: "Set `PermitEmptyPasswords no` di `/etc/ssh/sshd_config`.",
  });

  // CIS 5.2.14: SSH PasswordAuthentication
  const passAuth = matchConfigValue(snapshot, "PasswordAuthentication");
  controls.push({
    controlId: "CIS-LNX-5.2.14",
    title: "Gunakan SSH Key Authentication (Nonaktifkan Password Auth)",
    category: "ssh",
    status:
      passAuth?.toLowerCase() === "no"
        ? "pass"
        : passAuth?.toLowerCase() === "yes"
          ? "fail"
          : "warn",
    severity: "high",
    evidence: passAuth
      ? `PasswordAuthentication ${passAuth}`
      : "Directive PasswordAuthentication belum dikonfigurasi eksplisit.",
    remediation: "Distribusikan SSH key terlebih dahulu, lalu set `PasswordAuthentication no`.",
  });

  // CIS 5.2.7: SSH MaxAuthTries
  const maxTriesRaw = matchConfigValue(snapshot, "MaxAuthTries");
  const maxTries = maxTriesRaw ? Number(maxTriesRaw) : NaN;
  controls.push({
    controlId: "CIS-LNX-5.2.7",
    title: "Batasi Percobaan Autentikasi SSH (MaxAuthTries <= 4)",
    category: "ssh",
    status:
      !Number.isNaN(maxTries) && maxTries <= 4
        ? "pass"
        : !Number.isNaN(maxTries)
          ? "fail"
          : "warn",
    severity: "medium",
    evidence: maxTriesRaw
      ? `MaxAuthTries ${maxTriesRaw}`
      : "MaxAuthTries tidak ditemukan (default OpenSSH adalah 6).",
    remediation: "Set `MaxAuthTries 4` di `/etc/ssh/sshd_config`.",
  });

  // CIS 3.1.1: Kernel IP Forwarding
  const ipForward = matchConfigValue(snapshot, "net\\.ipv4\\.ip_forward");
  controls.push({
    controlId: "CIS-LNX-3.1.1",
    title: "Nonaktifkan IPv4 Packet Forwarding pada Host Non-Router",
    category: "kernel",
    status:
      ipForward === "0" ? "pass" : ipForward === "1" ? "fail" : "warn",
    severity: "medium",
    evidence: ipForward
      ? `net.ipv4.ip_forward = ${ipForward}`
      : "Parameter sysctl net.ipv4.ip_forward tidak tercantum.",
    remediation: "Set `net.ipv4.ip_forward = 0` di `/etc/sysctl.d/99-hardening.conf`.",
  });

  // CIS 3.2.8: TCP SYN Cookies
  const synCookies = matchConfigValue(snapshot, "net\\.ipv4\\.tcp_syncookies");
  controls.push({
    controlId: "CIS-LNX-3.2.8",
    title: "Aktifkan Proteksi SYN Flood (tcp_syncookies = 1)",
    category: "kernel",
    status:
      synCookies === "1" ? "pass" : synCookies === "0" ? "fail" : "warn",
    severity: "high",
    evidence: synCookies
      ? `net.ipv4.tcp_syncookies = ${synCookies}`
      : "Parameter net.ipv4.tcp_syncookies tidak ditemukan.",
    remediation: "Set `net.ipv4.tcp_syncookies = 1` dan jalankan `sysctl -p`.",
  });

  // CIS 1.5.2: Kernel ASLR
  const aslr = matchConfigValue(snapshot, "kernel\\.randomize_va_space");
  controls.push({
    controlId: "CIS-LNX-1.5.2",
    title: "Aktifkan Address Space Layout Randomization (ASLR = 2)",
    category: "kernel",
    status: aslr === "2" ? "pass" : aslr ? "fail" : "warn",
    severity: "high",
    evidence: aslr
      ? `kernel.randomize_va_space = ${aslr}`
      : "Parameter kernel.randomize_va_space tidak tercantum.",
    remediation: "Set `kernel.randomize_va_space = 2` di `/etc/sysctl.d/99-hardening.conf`.",
  });

  // CIS 3.5: Host Firewall Active
  const fwActive =
    /ufw.*active|status:\s*active|firewalld.*running|nftables.*active/i.test(snapshot);
  const fwInactive = /ufw.*inactive|status:\s*inactive|firewalld.*dead/i.test(snapshot);
  controls.push({
    controlId: "CIS-LNX-3.5.1",
    title: "Aktifkan Host Firewall (UFW / firewalld / nftables)",
    category: "firewall",
    status: fwActive ? "pass" : fwInactive ? "fail" : "warn",
    severity: "high",
    evidence: fwActive
      ? "Host firewall terdeteksi aktif."
      : fwInactive
        ? "Host firewall terdeteksi NONAKTIF."
        : "Status UFW/firewalld tidak disertakan dalam snapshot.",
    remediation: "Aktifkan UFW (`ufw default deny incoming && ufw allow ssh && ufw enable`).",
  });

  // CIS 2.3: Insecure legacy services
  const insecureServices = ["telnet", "rsh-server", "vsftpd", "ftp"].filter((svc) =>
    lower.includes(svc),
  );
  controls.push({
    controlId: "CIS-LNX-2.3.1",
    title: "Hapus Layanan Cleartext Legacy (Telnet / FTP / RSH)",
    category: "service",
    status: insecureServices.length === 0 ? "pass" : "fail",
    severity: "high",
    evidence:
      insecureServices.length === 0
        ? "Tidak ditemukan referensi layanan cleartext legacy."
        : `Terdeteksi referensi layanan berisiko: ${insecureServices.join(", ")}.`,
    remediation: "Nonaktifkan & hapus paket telnet/ftp/rsh; ganti dengan SFTP/SSH.",
  });

  return controls;
}

function evaluateWindowsControls(snapshot: string): CisControlFinding[] {
  const controls: CisControlFinding[] = [];

  const smb1Disabled = /smb1protocol.*false|smb1\s*=\s*0/i.test(snapshot);
  const smb1Enabled = /smb1protocol.*true|smb1\s*=\s*1/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-18.3.1",
    title: "Nonaktifkan Protokol SMBv1",
    category: "windows_policy",
    status: smb1Disabled ? "pass" : smb1Enabled ? "fail" : "warn",
    severity: "critical",
    evidence: smb1Disabled
      ? "SMBv1 terkonfigurasi nonaktif."
      : smb1Enabled
        ? "SMBv1 terdeteksi AKTIF (rentan EternalBlue/ransomware)."
        : "Status SMBv1 tidak ditemukan dalam snapshot.",
    remediation:
      "Jalankan `Disable-WindowsOptionalFeature -Online -FeatureName SMB1Protocol` via PowerShell Admin.",
  });

  const nlaEnabled = /userauthentication\s*[=:]\s*1|nla.*enabled/i.test(snapshot);
  const nlaDisabled = /userauthentication\s*[=:]\s*0|nla.*disabled/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-18.9.65",
    title: "Wajibkan Network Level Authentication (NLA) untuk RDP",
    category: "windows_policy",
    status: nlaEnabled ? "pass" : nlaDisabled ? "fail" : "warn",
    severity: "high",
    evidence: nlaEnabled
      ? "RDP NLA aktif (UserAuthentication = 1)."
      : nlaDisabled
        ? "RDP NLA NONAKTIF."
        : "Konfigurasi RDP NLA tidak ditemukan.",
    remediation: "Aktifkan Require user authentication for remote connections by using NLA.",
  });

  const defenderOn = /realtimeprotectionenabled.*true|defender.*enabled/i.test(snapshot);
  const defenderOff = /realtimeprotectionenabled.*false|defender.*disabled/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-18.9.47",
    title: "Aktifkan Microsoft Defender Real-Time Protection",
    category: "windows_policy",
    status: defenderOn ? "pass" : defenderOff ? "fail" : "warn",
    severity: "critical",
    evidence: defenderOn
      ? "Real-Time Protection aktif."
      : defenderOff
        ? "Real-Time Protection NONAKTIF."
        : "Status Microsoft Defender tidak tercantum.",
    remediation: "Aktifkan melalui GPO / `Set-MpPreference -DisableRealtimeMonitoring $false`.",
  });

  const minLenRaw = matchConfigValue(snapshot, "MinimumPasswordLength");
  const minLen = minLenRaw ? Number(minLenRaw) : NaN;
  controls.push({
    controlId: "CIS-WIN-1.1.4",
    title: "Kebijakan Panjang Password Minimal >= 12 Karakter",
    category: "auth",
    status:
      !Number.isNaN(minLen) && minLen >= 12
        ? "pass"
        : !Number.isNaN(minLen)
          ? "fail"
          : "warn",
    severity: "high",
    evidence: minLenRaw
      ? `MinimumPasswordLength = ${minLenRaw}`
      : "MinimumPasswordLength tidak tercantum dalam policy snapshot.",
    remediation: "Atur Password Policy Minimum password length ke 14 karakter pada GPO.",
  });

  return controls;
}

async function queryOsvVulnerabilities(
  packages: Array<{ name: string; version: string; ecosystem: string }>,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ hits: PackageVulnHit[]; queried: boolean }> {
  if (packages.length === 0) {
    return { hits: [], queried: false };
  }

  const hits: PackageVulnHit[] = [];

  for (const pkg of packages) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetchImpl("https://api.osv.dev/v1/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: pkg.version,
          package: {
            name: pkg.name,
            ecosystem: pkg.ecosystem,
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok) continue;

      const data = (await res.json()) as {
        vulns?: Array<{
          id?: string;
          summary?: string;
          aliases?: string[];
        }>;
      };

      for (const vuln of (data.vulns ?? []).slice(0, 5)) {
        if (!vuln.id) continue;
        hits.push({
          packageName: pkg.name,
          version: pkg.version,
          ecosystem: pkg.ecosystem,
          vulnId: vuln.id,
          summary: vuln.summary ?? "Kerentanan terdaftar di OSV.dev",
          aliases: Array.isArray(vuln.aliases) ? vuln.aliases : [],
        });
      }
    } catch {
      // Skip transient OSV network failures without crashing deterministic CIS audit.
    } finally {
      clearTimeout(timer);
    }
  }

  return { hits, queried: true };
}

export async function runOsHardeningAudit(
  rawInput: OsHardeningAuditInput,
  deps: OsHardeningDependencies = {},
): Promise<OsHardeningReport> {
  const input = OsHardeningAuditInputSchema.parse(rawInput);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 10_000;

  const controls =
    input.osFamily === "linux"
      ? evaluateLinuxControls(input.configSnapshot)
      : evaluateWindowsControls(input.configSnapshot);

  const osvResult = await queryOsvVulnerabilities(
    input.packages,
    fetchImpl,
    timeoutMs,
  );

  const passedCount = controls.filter((c) => c.status === "pass").length;
  const failedCount = controls.filter((c) => c.status === "fail").length;
  const warnCount = controls.filter((c) => c.status === "warn").length;

  const total = Math.max(1, controls.length);
  let complianceScore = Math.round(((passedCount + warnCount * 0.4) / total) * 100);
  if (osvResult.hits.length > 0) {
    complianceScore = Math.max(0, complianceScore - Math.min(25, osvResult.hits.length * 8));
  }

  const hasCriticalFail = controls.some(
    (c) => c.status === "fail" && c.severity === "critical",
  );
  const riskLevel: OsHardeningReport["riskLevel"] =
    hasCriticalFail || complianceScore < 45
      ? "critical"
      : failedCount > 0 || osvResult.hits.length > 0 || complianceScore < 70
        ? "high"
        : warnCount > 0 || complianceScore < 90
          ? "medium"
          : "low";

  const sourcesUsed = [`cis_benchmark_${input.osFamily}_rule_engine`];
  if (osvResult.queried) {
    sourcesUsed.push("osv_dev_cve_api");
  }

  return {
    osFamily: input.osFamily,
    hostname: input.hostname,
    osVersion: input.osVersion,
    complianceScore,
    riskLevel,
    passedCount,
    failedCount,
    warnCount,
    controls,
    cveFindings: osvResult.hits,
    sourcesUsed,
    requiresHitlForRemediation: true,
  };
}
