import type { DataClassification } from "@/lib/schemas/security";
import type { AssetProfile, OsFamily } from "@/features/os-hardening/types";

export interface OsHardeningDemoPreset {
  id: string;
  label: string;
  badge: string;
  description: string;
  osFamily: OsFamily;
  assetProfile: AssetProfile;
  hostname: string;
  osVersion: string;
  packagesCsv: string;
  ecosystem: string;
  configSnapshot: string;
}

export const OSV_ECOSYSTEM_OPTIONS = [
  "Ubuntu",
  "Debian",
  "Alpine",
  "Red Hat",
  "PyPI",
  "npm",
  "Go",
  "NuGet",
] as const;

export const OS_HARDENING_DEMO_PRESETS: OsHardeningDemoPreset[] = [
  {
    id: "win-workstation-vuln",
    label: "Laptop Pegawai Windows (Rentan)",
    badge: "DEMO JURI • ENDPOINT",
    description:
      "Simulasi laptop kerja pegawai dengan BitLocker mati, SMBv1 aktif, Firewall mati, dan sandi lemah.",
    osFamily: "windows",
    assetProfile: "workstation",
    hostname: "LAPTOP-PEGAWAI-014",
    osVersion: "Windows 11 Pro 23H2",
    packagesCsv: "",
    ecosystem: "NuGet",
    configSnapshot: [
      "# GUARDIANS Read-Only Windows Workstation Snapshot",
      "Hostname: LAPTOP-PEGAWAI-014",
      "SMB1Protocol: True",
      "RealTimeProtectionEnabled: False",
      "FirewallProfile: False",
      "BitLockerProtectionStatus: Off",
      "UserAuthentication = 0",
      "MinimumPasswordLength = 6",
      "EnableLUA = 0",
      "GuestAccountEnabled = True",
      "EnableMulticast = 1",
      "EnableScriptBlockLogging = 0",
      "PUAProtection = 0",
      "MemoryIntegrity = 0",
    ].join("\n"),
  },
  {
    id: "win-workstation-hardened",
    label: "Laptop Pegawai Windows (Patuh CIS)",
    badge: "STANDAR AMAN",
    description:
      "Laptop pegawai terstandar: BitLocker aktif, Defender & Firewall menyala, SMBv1 & RDP nonaktif.",
    osFamily: "windows",
    assetProfile: "workstation",
    hostname: "LAPTOP-PIMPINAN-001",
    osVersion: "Windows 11 Enterprise 24H2",
    packagesCsv: "",
    ecosystem: "NuGet",
    configSnapshot: [
      "# GUARDIANS Read-Only Windows Workstation Snapshot",
      "Hostname: LAPTOP-PIMPINAN-001",
      "SMB1Protocol: False",
      "RealTimeProtectionEnabled: True",
      "FirewallProfiles: All Enabled",
      "BitLockerProtectionStatus: On",
      "fDenyTSConnections = 1",
      "MinimumPasswordLength = 14",
      "EnableLUA = 1",
      "GuestAccountEnabled = False",
      "EnableMulticast = 0",
      "EnableScriptBlockLogging = 1",
      "PUAProtection = 1",
      "MemoryIntegrity = 1",
    ].join("\n"),
  },
  {
    id: "linux-server-vuln",
    label: "Server Layanan Linux (Rentan + CVE)",
    badge: "DEMO JURI • SERVER",
    description:
      "Server layanan publik dengan root SSH aktif, UFW mati, dan paket OpenSSH rentan (cek CVE OSV.dev).",
    osFamily: "linux",
    assetProfile: "server",
    hostname: "srv-layanan-publik-01",
    osVersion: "Ubuntu 22.04 LTS",
    packagesCsv: "openssh-server@1:8.9p1-3ubuntu0.1, openssl@3.0.2-0ubuntu1",
    ecosystem: "Ubuntu",
    configSnapshot: [
      "# GUARDIANS Read-Only Linux Server Snapshot",
      "PermitRootLogin yes",
      "PermitEmptyPasswords no",
      "PasswordAuthentication yes",
      "MaxAuthTries 6",
      "X11Forwarding yes",
      "LogLevel QUIET",
      "net.ipv4.ip_forward = 1",
      "net.ipv4.tcp_syncookies = 0",
      "net.ipv4.conf.all.accept_redirects = 1",
      "kernel.randomize_va_space = 2",
      "kernel.dmesg_restrict = 0",
      "ufw status: inactive",
      "PASS_MAX_DAYS 99999",
      "active_services: sshd, nginx, telnet",
    ].join("\n"),
  },
  {
    id: "linux-server-hardened",
    label: "Server Layanan Linux (Hardened CIS)",
    badge: "STANDAR AMAN",
    description:
      "Server Ubuntu 24.04 terstandar CIS penuh: SSH key-only, kernel hardened, UFW aktif, rotasi sandi 90 hari.",
    osFamily: "linux",
    assetProfile: "server",
    hostname: "srv-inti-spbe-01",
    osVersion: "Ubuntu 24.04 LTS",
    packagesCsv: "",
    ecosystem: "Ubuntu",
    configSnapshot: [
      "# GUARDIANS Read-Only Linux Server Snapshot",
      "PermitRootLogin no",
      "PermitEmptyPasswords no",
      "PasswordAuthentication no",
      "MaxAuthTries 4",
      "X11Forwarding no",
      "ClientAliveInterval 300",
      "LogLevel VERBOSE",
      "net.ipv4.ip_forward = 0",
      "net.ipv4.tcp_syncookies = 1",
      "net.ipv4.conf.all.accept_redirects = 0",
      "kernel.randomize_va_space = 2",
      "kernel.dmesg_restrict = 1",
      "ufw status: active",
      "PASS_MAX_DAYS 90",
    ].join("\n"),
  },
];

export interface CollectorScriptBundle {
  fileName: string;
  languageLabel: string;
  oneLiner: string;
  fullScript: string;
  steps: string[];
}

/**
 * Generates a 100% read-only agentless snapshot collector script that employees
 * or IT staff can safely run on their own Windows or Linux machine and upload
 * directly into GUARDIANS OS Hardening Audit.
 */
export function generateReadOnlyCollectorScript(
  osFamily: OsFamily,
  assetProfile: AssetProfile,
): CollectorScriptBundle {
  if (osFamily === "windows") {
    const fileName =
      assetProfile === "workstation"
        ? "guardians-selfcheck-windows.ps1"
        : "guardians-servercheck-windows.ps1";

    const fullScript = [
      "# =============================================================================",
      "# GUARDIANS Agentless Self-Check Collector (Windows 10/11 & Windows Server)",
      "# 100% READ-ONLY: Hanya membaca status keamanan sistem. Tidak mengubah apa pun",
      "# dan tidak membaca dokumen pribadi pengguna.",
      "# =============================================================================",
      "$ErrorActionPreference = 'SilentlyContinue'",
      "$outFile = Join-Path $PWD \"guardians-snapshot-$($env:COMPUTERNAME).txt\"",
      "$lines = New-Object System.Collections.Generic.List[string]",
      "$lines.Add('# GUARDIANS Read-Only Windows Snapshot')",
      "$lines.Add(\"Hostname: $($env:COMPUTERNAME)\")",
      "$nt = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'",
      "$prod = [string]$nt.ProductName",
      "if ([int]$nt.CurrentBuild -ge 22000 -and $prod -match 'Windows 10') { $prod = $prod -replace 'Windows 10', 'Windows 11' }",
      "$lines.Add(\"OSVersion: $($prod) $($nt.DisplayVersion) (Build $($nt.CurrentBuild))\")",
      "",
      "# 1. SMBv1 Check (Registry - works without Admin)",
      "$smbReg = (Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters' -Name SMB1).SMB1",
      "if ($smbReg -eq 1) { $lines.Add('SMB1Protocol: True') } else { $lines.Add('SMB1Protocol: False') }",
      "",
      "# 2. Microsoft Defender Real-Time Protection (cmdlet + Registry fallback)",
      "$mp = Get-MpComputerStatus",
      "if ($null -ne $mp -and $null -ne $mp.RealTimeProtectionEnabled) {",
      "  $lines.Add(\"RealTimeProtectionEnabled: $($mp.RealTimeProtectionEnabled)\")",
      "} else {",
      "  $wdStart = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\WinDefend' -Name Start).Start",
      "  $wdDis = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows Defender\\Real-Time Protection' -Name DisableRealtimeMonitoring).DisableRealtimeMonitoring",
      "  $lines.Add(\"WinDefendStart = $wdStart\")",
      "  $lines.Add(\"DisableRealtimeMonitoring = $(if ($null -ne $wdDis) { $wdDis } else { '0' })\")",
      "}",
      "",
      "# 3. Windows Defender Firewall (All 3 Profiles via Registry - works without Admin)",
      "$fwD = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\DomainProfile' -Name EnableFirewall).EnableFirewall",
      "$fwP = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\StandardProfile' -Name EnableFirewall).EnableFirewall",
      "$fwPub = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\PublicProfile' -Name EnableFirewall).EnableFirewall",
      "$lines.Add(\"FirewallDomain = $fwD\")",
      "$lines.Add(\"FirewallPrivate = $fwP\")",
      "$lines.Add(\"FirewallPublic = $fwPub\")",
      "",
      "# 4. BitLocker Status (Drive C:)",
      "$bl = Get-BitLockerVolume -MountPoint 'C:'",
      "if ($null -ne $bl) { $lines.Add(\"BitLockerProtectionStatus: $($bl.ProtectionStatus)\") } else { $lines.Add('BitLockerProtectionStatus: Admin_Required') }",
      "",
      "# 5. RDP & Network Level Authentication (NLA)",
      "$rdpDeny = (Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server' -Name fDenyTSConnections).fDenyTSConnections",
      "$nla = (Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server\\WinStations\\RDP-Tcp' -Name UserAuthentication).UserAuthentication",
      "if ($null -ne $rdpDeny) { $lines.Add(\"fDenyTSConnections = $rdpDeny\") }",
      "if ($null -ne $nla) { $lines.Add(\"UserAuthentication = $nla\") }",
      "",
      "# 6. Password Minimum Length (net accounts)",
      "$netAcc = net accounts | Select-String 'Minimum password length'",
      "if ($netAcc) { $lines.Add(($netAcc.Line -replace '\\s+', ' ').Trim()) }",
      "",
      "# 7. UAC (EnableLUA)",
      "$uac = (Get-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' -Name EnableLUA).EnableLUA",
      "if ($null -ne $uac) { $lines.Add(\"EnableLUA = $uac\") }",
      "",
      "# 8. Guest Account Status",
      "$guest = Get-LocalUser -Name 'Guest'",
      "if ($null -ne $guest) { $lines.Add(\"GuestAccountEnabled = $($guest.Enabled)\") }",
      "",
      "# 9. LLMNR Policy (EnableMulticast)",
      "$llmnr = (Get-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -Name EnableMulticast).EnableMulticast",
      "if ($null -ne $llmnr) { $lines.Add(\"EnableMulticast = $llmnr\") } else { $lines.Add('EnableMulticast = 1') }",
      "",
      "# 10. PowerShell ScriptBlock Logging",
      "$psLog = (Get-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\PowerShell\\ScriptBlockLogging' -Name EnableScriptBlockLogging).EnableScriptBlockLogging",
      "if ($null -ne $psLog) { $lines.Add(\"EnableScriptBlockLogging = $psLog\") } else { $lines.Add('EnableScriptBlockLogging = 0') }",
      "",
      "# 11. App & Browser Control (PUA Protection)",
      "$pua = (Get-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows Defender' -Name PUAProtection).PUAProtection",
      "if ($null -ne $pua) { $lines.Add(\"PUAProtection = $pua\") } else { $lines.Add('PUAProtection = 0') }",
      "",
      "# 12. Device Security - Memory Integrity (Core Isolation / HVCI)",
      "$hvci = (Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity' -Name Enabled).Enabled",
      "if ($null -ne $hvci) { $lines.Add(\"MemoryIntegrity = $hvci\") } else { $lines.Add('MemoryIntegrity = 0') }",
      "",
      "$lines | Set-Content -Path $outFile -Encoding UTF8",
      "$lines -join \"`r`n\" | Set-Clipboard",
      "Write-Host \"[BERHASIL] Snapshot aman tersimpan di: $outFile dan tersalin ke Clipboard!\" -ForegroundColor Green",
      "Write-Host 'Langkah berikutnya: Tempel (Ctrl+V) atau unggah file tersebut ke GUARDIANS OS Hardening.' -ForegroundColor Cyan",
    ].join("\n");

    const oneLiner = `powershell -NoProfile -ExecutionPolicy Bypass -File .\\${fileName}`;

    return {
      fileName,
      languageLabel: "Windows PowerShell (.ps1)",
      oneLiner,
      fullScript,
      steps: [
        "Unduh skrip collector aman (.ps1) ke laptop/server Windows Anda.",
        "Klik kanan folder lalu buka PowerShell (Run as Administrator disarankan agar status BitLocker terbaca).",
        `Jalankan: ${oneLiner}`,
        "Hasil otomatis tersalin ke Clipboard dan tersimpan sebagai file .txt, tinggal tempel (Ctrl+V) atau unggah ke formulir di bawah.",
      ],
    };
  }

  const fileName =
    assetProfile === "workstation"
      ? "guardians-selfcheck-linux.sh"
      : "guardians-servercheck-linux.sh";

  const fullScript = [
    "#!/usr/bin/env bash",
    "# =============================================================================",
    "# GUARDIANS Agentless Self-Check Collector (Linux Desktop & Server)",
    "# 100% READ-ONLY: Hanya membaca status konfigurasi OS tanpa mengubah sistem.",
    "# =============================================================================",
    "OUT=\"guardians-snapshot-$(hostname).txt\"",
    "{",
    "  echo '# GUARDIANS Read-Only Linux Snapshot'",
    "  echo \"Hostname: $(hostname)\"",
    "  if [ -f /etc/ssh/sshd_config ]; then",
    "    grep -Ei '^(PermitRootLogin|PermitEmptyPasswords|PasswordAuthentication|MaxAuthTries|X11Forwarding|ClientAliveInterval|LogLevel)\\b' /etc/ssh/sshd_config 2>/dev/null || true",
    "  else",
    "    echo 'sshd: not-installed'",
    "  fi",
    "  sysctl net.ipv4.ip_forward net.ipv4.tcp_syncookies net.ipv4.conf.all.accept_redirects kernel.randomize_va_space kernel.dmesg_restrict 2>/dev/null || true",
    "  if command -v ufw >/dev/null 2>&1; then",
    "    ufw status 2>/dev/null | head -n 1 || echo 'ufw status: unknown'",
    "  elif command -v firewall-cmd >/dev/null 2>&1; then",
    "    echo \"firewalld: $(firewall-cmd --state 2>/dev/null || echo dead)\"",
    "  fi",
    "  grep -Ei '^PASS_MAX_DAYS' /etc/login.defs 2>/dev/null || true",
    "  systemctl list-units --type=service --state=running 2>/dev/null | grep -Eoi 'telnet|rsh-server|vsftpd' || true",
    "} > \"$OUT\"",
    "echo \"[BERHASIL] Snapshot tersimpan di $OUT, silakan unggah atau tempel isinya ke GUARDIANS.\"",
  ].join("\n");

  const oneLiner = `bash ./${fileName}`;

  return {
    fileName,
    languageLabel: "Linux Bash (.sh)",
    oneLiner,
    fullScript,
    steps: [
      "Unduh skrip collector aman (.sh) ke perangkat atau server Linux Anda.",
      `Jalankan secara read-only di terminal: ${oneLiner}`,
      "Unggah file guardians-snapshot-*.txt yang dihasilkan atau tempel isinya langsung ke GUARDIANS.",
    ],
  };
}

/** A request naming a real host or carrying failed controls from a scan describes an internal asset. */
export function classifyScriptGenerationRequest(input: {
  hostname?: string | null;
  failedControls: readonly unknown[];
}): DataClassification {
  return input.hostname?.trim() || input.failedControls.length > 0 ? "internal_sensitive" : "public_ioc";
}
