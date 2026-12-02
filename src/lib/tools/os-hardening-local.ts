import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { AssetProfile, OsFamily } from "@/features/os-hardening/types";

const execFileAsync = promisify(execFile);

export interface LocalHostTelemetry {
  hostname: string;
  osFamily: OsFamily;
  assetProfile: AssetProfile;
  osVersion: string;
  platform: string;
  arch: string;
  cpuCount: number;
  totalMemoryGb: number;
  uptimeHours: number;
  collectedAt: string;
  collectorEngine: string;
  configSnapshot: string;
}

// Strictly hardcoded, 100% read-only PowerShell fallback (encoded UTF-16LE Base64 so newlines never break).
const WINDOWS_READONLY_PROBE_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$nt = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
$prod = [string]$nt.ProductName
$disp = [string]$nt.DisplayVersion
$build = [int]$nt.CurrentBuild
if ($build -ge 22000 -and $prod -match 'Windows 10') { $prod = $prod -replace 'Windows 10', 'Windows 11' }
Write-Output ('Hostname: ' + $env:COMPUTERNAME)
Write-Output ('OSVersion: ' + ($prod + ' ' + $disp + ' (Build ' + $build + ')').Trim())
$smb = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' -Name SMB1).SMB1
Write-Output ('SMB1Protocol: ' + $(if ($smb -eq 1) { 'True' } else { 'False' }))
$wdStart = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\WinDefend' -Name Start).Start
$wdDis = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows Defender\\Real-Time Protection' -Name DisableRealtimeMonitoring).DisableRealtimeMonitoring
Write-Output ('WinDefendStart = ' + $wdStart)
Write-Output ('DisableRealtimeMonitoring = ' + $(if ($null -ne $wdDis) { $wdDis } else { '0' }))
$fwD = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\DomainProfile' -Name EnableFirewall).EnableFirewall
$fwP = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\StandardProfile' -Name EnableFirewall).EnableFirewall
$fwPub = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\PublicProfile' -Name EnableFirewall).EnableFirewall
Write-Output ('FirewallDomain = ' + $fwD)
Write-Output ('FirewallPrivate = ' + $fwP)
Write-Output ('FirewallPublic = ' + $fwPub)
$pua = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows Defender' -Name PUAProtection).PUAProtection
Write-Output ('PUAProtection = ' + $(if ($null -ne $pua) { $pua } else { '0' }))
$hvci = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity' -Name Enabled).Enabled
Write-Output ('MemoryIntegrity = ' + $(if ($null -ne $hvci) { $hvci } else { '0' }))
Write-Output 'BitLockerProtectionStatus: Admin_Required'
$rdp = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server' -Name fDenyTSConnections).fDenyTSConnections
$nla = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server\\WinStations\\RDP-Tcp' -Name UserAuthentication).UserAuthentication
Write-Output ('fDenyTSConnections = ' + $(if ($null -ne $rdp) { $rdp } else { '1' }))
Write-Output ('UserAuthentication = ' + $(if ($null -ne $nla) { $nla } else { '1' }))
$uac = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' -Name EnableLUA).EnableLUA
Write-Output ('EnableLUA = ' + $(if ($null -ne $uac) { $uac } else { '0' }))
$ll = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -Name EnableMulticast).EnableMulticast
Write-Output ('EnableMulticast = ' + $(if ($null -ne $ll) { $ll } else { '1' }))
$ps = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\PowerShell\\ScriptBlockLogging' -Name EnableScriptBlockLogging).EnableScriptBlockLogging
Write-Output ('EnableScriptBlockLogging = ' + $(if ($null -ne $ps) { $ps } else { '0' }))
`;

function safeReadFile(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

async function collectWindowsLocalSnapshot(): Promise<{
  osVersion: string;
  assetProfile: AssetProfile;
  collectorEngine: string;
  configSnapshot: string;
}> {
  const fallbackVersion = `${os.version()} (${os.release()})`;
  const nativeExePath = path.resolve(
    process.cwd(),
    "agents",
    "windows",
    "bin",
    "Guardians-OS-Scanner.exe",
  );

  // 1. Primary: Execute our fast (<0.5s), zero-escaping native C# read-only scanner binary.
  if (fs.existsSync(nativeExePath)) {
    try {
      const { stdout } = await execFileAsync(nativeExePath, ["--stdout"], {
        timeout: 9_000,
        maxBuffer: 512 * 1024,
        windowsHide: true,
      });

      const snapshot = stdout.trim();
      if (snapshot.includes("Hostname:")) {
        const osMatch = snapshot.match(/^OSVersion:\s*(.+)$/im);
        const detectedVersion = osMatch?.[1]?.trim() || fallbackVersion;
        return {
          osVersion: detectedVersion,
          assetProfile: /server/i.test(detectedVersion) ? "server" : "workstation",
          collectorEngine: "Guardians-OS-Scanner.exe (Native Win32 Read-Only)",
          configSnapshot: snapshot,
        };
      }
    } catch {
      // Fall through cleanly to PowerShell -EncodedCommand fallback.
    }
  }

  // 2. Fallback: UTF-16LE Base64 -EncodedCommand (immune to newline/quote parsing issues).
  try {
    const encoded = Buffer.from(WINDOWS_READONLY_PROBE_SCRIPT, "utf16le").toString(
      "base64",
    );
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      {
        timeout: 12_000,
        maxBuffer: 512 * 1024,
        windowsHide: true,
      },
    );

    const cleanedLines = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("System error"));

    const snapshot = [
      "# GUARDIANS Live Local Host Inspection (Windows PowerShell EncodedCommand)",
      ...cleanedLines,
    ].join("\n");

    const osMatch = snapshot.match(/^OSVersion:\s*(.+)$/im);
    const detectedVersion = osMatch?.[1]?.trim() || fallbackVersion;

    return {
      osVersion: detectedVersion,
      assetProfile: /server/i.test(detectedVersion) ? "server" : "workstation",
      collectorEngine: "PowerShell Registry Read-Only Probe",
      configSnapshot: snapshot,
    };
  } catch {
    return {
      osVersion: fallbackVersion,
      assetProfile: /server/i.test(fallbackVersion) ? "server" : "workstation",
      collectorEngine: "Node.js OS Fallback",
      configSnapshot: [
        "# GUARDIANS Live Local Host Fallback Snapshot",
        `Hostname: ${os.hostname()}`,
        `OSVersion: ${fallbackVersion}`,
      ].join("\n"),
    };
  }
}

async function collectLinuxLocalSnapshot(): Promise<{
  osVersion: string;
  assetProfile: AssetProfile;
  collectorEngine: string;
  configSnapshot: string;
}> {
  const lines: string[] = [
    "# GUARDIANS Live Local Host Inspection (Linux Read-Only)",
    `Hostname: ${os.hostname()}`,
  ];

  const osRelease = safeReadFile("/etc/os-release") ?? "";
  const prettyMatch = osRelease.match(/^PRETTY_NAME="?([^"\r\n]+)"?/m);
  const osVersion = prettyMatch?.[1]?.trim() || `Linux ${os.release()}`;
  lines.push(`OSVersion: ${osVersion}`);

  const sshdConfig = safeReadFile("/etc/ssh/sshd_config");
  if (sshdConfig) {
    const sshKeys = [
      "PermitRootLogin",
      "PermitEmptyPasswords",
      "PasswordAuthentication",
      "MaxAuthTries",
      "X11Forwarding",
      "ClientAliveInterval",
      "LogLevel",
    ];
    for (const key of sshKeys) {
      const m = sshdConfig.match(new RegExp(`^\\s*${key}\\s+([^\\r\\n#]+)`, "im"));
      if (m?.[1]) {
        lines.push(`${key} ${m[1].trim()}`);
      }
    }
  } else {
    lines.push("sshd: not-installed");
  }

  const sysctlMap: Array<[string, string]> = [
    ["net.ipv4.ip_forward", "/proc/sys/net/ipv4/ip_forward"],
    ["net.ipv4.tcp_syncookies", "/proc/sys/net/ipv4/tcp_syncookies"],
    [
      "net.ipv4.conf.all.accept_redirects",
      "/proc/sys/net/ipv4/conf/all/accept_redirects",
    ],
    ["kernel.randomize_va_space", "/proc/sys/kernel/randomize_va_space"],
    ["kernel.dmesg_restrict", "/proc/sys/kernel/dmesg_restrict"],
  ];

  for (const [key, procPath] of sysctlMap) {
    const val = safeReadFile(procPath)?.trim();
    if (val) {
      lines.push(`${key} = ${val}`);
    }
  }

  const loginDefs = safeReadFile("/etc/login.defs");
  const passMaxMatch = loginDefs?.match(/^\s*PASS_MAX_DAYS\s+(\d+)/m);
  if (passMaxMatch?.[1]) {
    lines.push(`PASS_MAX_DAYS ${passMaxMatch[1]}`);
  }

  try {
    const { stdout } = await execFileAsync("ufw", ["status"], { timeout: 3_000 });
    const firstLine = stdout.split(/\r?\n/)[0]?.trim();
    if (firstLine) lines.push(`ufw ${firstLine}`);
  } catch {
    // ufw may require root or not be installed.
  }

  return {
    osVersion,
    assetProfile: sshdConfig ? "server" : "workstation",
    collectorEngine: "Linux Native ProcFS & Config Read-Only",
    configSnapshot: lines.join("\n"),
  };
}

/**
 * Collects authentic, read-only security posture telemetry from the machine
 * currently hosting GUARDIANS. Never executes user-supplied input.
 */
export async function collectLocalHostOsSnapshot(): Promise<LocalHostTelemetry> {
  const platform = process.platform;
  const hostname = os.hostname();
  const cpuCount = os.cpus().length;
  const totalMemoryGb = Math.round((os.totalmem() / 1024 ** 3) * 10) / 10;
  const uptimeHours = Math.round((os.uptime() / 3600) * 10) / 10;
  const collectedAt = new Date().toISOString();

  if (platform === "win32") {
    const win = await collectWindowsLocalSnapshot();
    return {
      hostname,
      osFamily: "windows",
      assetProfile: win.assetProfile,
      osVersion: win.osVersion,
      platform,
      arch: os.arch(),
      cpuCount,
      totalMemoryGb,
      uptimeHours,
      collectedAt,
      collectorEngine: win.collectorEngine,
      configSnapshot: win.configSnapshot,
    };
  }

  const linux = await collectLinuxLocalSnapshot();
  return {
    hostname,
    osFamily: "linux",
    assetProfile: linux.assetProfile,
    osVersion: linux.osVersion,
    platform,
    arch: os.arch(),
    cpuCount,
    totalMemoryGb,
    uptimeHours,
    collectedAt,
    collectorEngine: linux.collectorEngine,
    configSnapshot: linux.configSnapshot,
  };
}
