import crypto from "node:crypto";
import { z } from "zod";
import type {
  AssetProfile,
  CisControlFinding,
  ExecutiveBrief,
  ExposedPortFinding,
  ForensicEstablishedConnection,
  ForensicSecurityEventSummary,
  ForensicStartupEntry,
  HostForensicsTriage,
  OsFamily,
  OsHardeningReport,
  PackageVulnHit,
  RemediationScriptBundle,
  StandardComplianceCoverage,
} from "@/features/os-hardening/types";

export const OsPackageSchema = z.object({
  name: z.string().trim().min(1).max(128),
  version: z.string().trim().min(1).max(64),
  ecosystem: z.string().trim().min(1).max(64).default("Ubuntu"),
});

export const OsHardeningAuditInputSchema = z.object({
  osFamily: z.enum(["linux", "windows"]).default("linux"),
  assetProfile: z.enum(["workstation", "server"]).default("server"),
  hostname: z.string().trim().min(1).max(255).default("server-instansi-01"),
  osVersion: z.string().trim().min(1).max(128).default("Ubuntu 22.04 LTS"),
  configSnapshot: z
    .string()
    .trim()
    .min(10, "Tempelkan atau unggah snapshot konfigurasi OS minimal 10 karakter.")
    .max(100_000),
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

function evaluateLinuxControls(
  snapshot: string,
  assetProfile: AssetProfile,
): CisControlFinding[] {
  const controls: CisControlFinding[] = [];
  const lower = snapshot.toLowerCase();
  const sshdInactive = /sshd\s*[:=]\s*(inactive|not-installed|disabled)/i.test(snapshot);

  // 1. CIS 5.2.10: SSH PermitRootLogin
  const permitRoot = matchConfigValue(snapshot, "PermitRootLogin");
  controls.push({
    controlId: "CIS-LNX-5.2.10",
    title: "Nonaktifkan Login Root Langsung via SSH",
    category: "ssh",
    status:
      permitRoot?.toLowerCase() === "no" || (assetProfile === "workstation" && sshdInactive)
        ? "pass"
        : permitRoot
          ? "fail"
          : "warn",
    severity: "critical",
    evidence: permitRoot
      ? `PermitRootLogin ${permitRoot}`
      : sshdInactive
        ? "Layanan SSH server tidak aktif pada workstation."
        : "Directive PermitRootLogin tidak ditemukan dalam snapshot.",
    remediation: "Set `PermitRootLogin no` di `/etc/ssh/sshd_config` lalu reload `sshd`.",
    businessImpact:
      "Jika login root SSH terbuka, penyerang dapat melakukan brute-force langsung ke akun tertinggi server instansi.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.2", "SPBE / BSSN"],
    remediationCommand:
      "sed -i 's/^#\\?PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config || echo 'PermitRootLogin no' >> /etc/ssh/sshd_config",
  });

  // 2. CIS 5.2.11: SSH PermitEmptyPasswords
  const emptyPass = matchConfigValue(snapshot, "PermitEmptyPasswords");
  controls.push({
    controlId: "CIS-LNX-5.2.11",
    title: "Larang Password Kosong pada SSH",
    category: "ssh",
    status:
      emptyPass?.toLowerCase() === "no" || (assetProfile === "workstation" && sshdInactive)
        ? "pass"
        : emptyPass?.toLowerCase() === "yes"
          ? "fail"
          : "warn",
    severity: "critical",
    evidence: emptyPass
      ? `PermitEmptyPasswords ${emptyPass}`
      : sshdInactive
        ? "Layanan SSH server tidak aktif pada workstation."
        : "Directive PermitEmptyPasswords tidak eksplisit.",
    remediation: "Set `PermitEmptyPasswords no` di `/etc/ssh/sshd_config`.",
    businessImpact:
      "Akun tanpa kata sandi memungkinkan pihak luar masuk ke sistem tanpa autentikasi apa pun.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.5", "SPBE / BSSN"],
    remediationCommand:
      "sed -i 's/^#\\?PermitEmptyPasswords.*/PermitEmptyPasswords no/' /etc/ssh/sshd_config || echo 'PermitEmptyPasswords no' >> /etc/ssh/sshd_config",
  });

  // 3. CIS 5.2.14: SSH PasswordAuthentication
  const passAuth = matchConfigValue(snapshot, "PasswordAuthentication");
  controls.push({
    controlId: "CIS-LNX-5.2.14",
    title: "Wajibkan SSH Key (Nonaktifkan Password Authentication)",
    category: "ssh",
    status:
      passAuth?.toLowerCase() === "no" || (assetProfile === "workstation" && sshdInactive)
        ? "pass"
        : passAuth?.toLowerCase() === "yes"
          ? "fail"
          : "warn",
    severity: "high",
    evidence: passAuth
      ? `PasswordAuthentication ${passAuth}`
      : sshdInactive
        ? "Layanan SSH server tidak aktif pada workstation."
        : "Directive PasswordAuthentication belum dikonfigurasi eksplisit.",
    remediation:
      "Distribusikan SSH public key terlebih dahulu, lalu set `PasswordAuthentication no`.",
    businessImpact:
      "Autentikasi kata sandi SSH rentan terhadap serangan tebak sandi otomatis (credential stuffing).",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.5", "SPBE / BSSN"],
    remediationCommand:
      "sed -i 's/^#\\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config || echo 'PasswordAuthentication no' >> /etc/ssh/sshd_config",
  });

  // 4. CIS 5.2.7: SSH MaxAuthTries
  const maxTriesRaw = matchConfigValue(snapshot, "MaxAuthTries");
  const maxTries = maxTriesRaw ? Number(maxTriesRaw) : NaN;
  controls.push({
    controlId: "CIS-LNX-5.2.7",
    title: "Batasi Percobaan Autentikasi SSH (MaxAuthTries <= 4)",
    category: "ssh",
    status:
      (!Number.isNaN(maxTries) && maxTries <= 4) ||
      (assetProfile === "workstation" && sshdInactive)
        ? "pass"
        : !Number.isNaN(maxTries)
          ? "fail"
          : "warn",
    severity: "medium",
    evidence: maxTriesRaw
      ? `MaxAuthTries ${maxTriesRaw}`
      : sshdInactive
        ? "Layanan SSH server tidak aktif."
        : "MaxAuthTries tidak ditemukan (default OpenSSH adalah 6).",
    remediation: "Set `MaxAuthTries 4` di `/etc/ssh/sshd_config`.",
    businessImpact:
      "Mempercepat pemutusan koneksi otomatis saat ada upaya brute-force login jarak jauh.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.5"],
    remediationCommand:
      "sed -i 's/^#\\?MaxAuthTries.*/MaxAuthTries 4/' /etc/ssh/sshd_config || echo 'MaxAuthTries 4' >> /etc/ssh/sshd_config",
  });

  // 5. CIS 5.2.6: SSH X11Forwarding
  const x11 = matchConfigValue(snapshot, "X11Forwarding");
  controls.push({
    controlId: "CIS-LNX-5.2.6",
    title: "Nonaktifkan X11Forwarding pada SSH",
    category: "ssh",
    status:
      x11?.toLowerCase() === "no" || (assetProfile === "workstation" && sshdInactive)
        ? "pass"
        : x11?.toLowerCase() === "yes"
          ? "fail"
          : "warn",
    severity: "medium",
    evidence: x11
      ? `X11Forwarding ${x11}`
      : sshdInactive
        ? "Layanan SSH server tidak aktif."
        : "Directive X11Forwarding tidak tercantum dalam snapshot.",
    remediation: "Set `X11Forwarding no` di `/etc/ssh/sshd_config`.",
    businessImpact:
      "Mencegah pembajakan sesi grafis dan perluasan permukaan serangan pada koneksi remote.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.9"],
    remediationCommand:
      "sed -i 's/^#\\?X11Forwarding.*/X11Forwarding no/' /etc/ssh/sshd_config || echo 'X11Forwarding no' >> /etc/ssh/sshd_config",
  });

  // 6. CIS 5.2.20: SSH ClientAliveInterval
  const aliveRaw = matchConfigValue(snapshot, "ClientAliveInterval");
  const aliveVal = aliveRaw ? Number(aliveRaw) : NaN;
  controls.push({
    controlId: "CIS-LNX-5.2.20",
    title: "Atur Batas Waktu Sesi Idle SSH (ClientAliveInterval <= 300)",
    category: "ssh",
    status:
      (!Number.isNaN(aliveVal) && aliveVal > 0 && aliveVal <= 300) ||
      (assetProfile === "workstation" && sshdInactive)
        ? "pass"
        : !Number.isNaN(aliveVal)
          ? "fail"
          : "warn",
    severity: "medium",
    evidence: aliveRaw
      ? `ClientAliveInterval ${aliveRaw}`
      : sshdInactive
        ? "Layanan SSH server tidak aktif."
        : "ClientAliveInterval belum dikonfigurasi (sesi idle tidak otomatis terputus).",
    remediation:
      "Set `ClientAliveInterval 300` dan `ClientAliveCountMax 0` di `/etc/ssh/sshd_config`.",
    businessImpact:
      "Sesi terminal yang lupa ditutup pegawai dapat disalahgunakan bila perangkat ditinggalkan.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.5", "SPBE / BSSN"],
    remediationCommand:
      "echo -e 'ClientAliveInterval 300\\nClientAliveCountMax 0' >> /etc/ssh/sshd_config",
  });

  // 7. CIS 5.2.4: SSH LogLevel
  const logLevel = matchConfigValue(snapshot, "LogLevel");
  controls.push({
    controlId: "CIS-LNX-5.2.4",
    title: "Aktifkan Pencatatan Audit SSH (LogLevel VERBOSE/INFO)",
    category: "logging",
    status:
      logLevel && /^(verbose|info)$/i.test(logLevel)
        ? "pass"
        : logLevel && /^quiet$/i.test(logLevel)
          ? "fail"
          : assetProfile === "workstation" && sshdInactive
            ? "pass"
            : "warn",
    severity: "low",
    evidence: logLevel
      ? `LogLevel ${logLevel}`
      : "Directive LogLevel SSH tidak tercantum (disarankan VERBOSE untuk jejak forensik).",
    remediation: "Set `LogLevel VERBOSE` di `/etc/ssh/sshd_config`.",
    businessImpact:
      "Tanpa log rinci, tim SOC kesulitan melacak siapa yang mengakses server saat terjadi insiden.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.15", "SPBE / BSSN"],
    remediationCommand:
      "sed -i 's/^#\\?LogLevel.*/LogLevel VERBOSE/' /etc/ssh/sshd_config || echo 'LogLevel VERBOSE' >> /etc/ssh/sshd_config",
  });

  // 8. CIS 3.1.1: Kernel IP Forwarding
  const ipForward = matchConfigValue(snapshot, "net\\.ipv4\\.ip_forward");
  controls.push({
    controlId: "CIS-LNX-3.1.1",
    title: "Nonaktifkan IPv4 Packet Forwarding pada Host Non-Router",
    category: "kernel",
    status: ipForward === "0" ? "pass" : ipForward === "1" ? "fail" : "warn",
    severity: "medium",
    evidence: ipForward
      ? `net.ipv4.ip_forward = ${ipForward}`
      : "Parameter sysctl net.ipv4.ip_forward tidak tercantum.",
    remediation: "Set `net.ipv4.ip_forward = 0` di `/etc/sysctl.d/99-hardening.conf`.",
    businessImpact:
      "Mencegah host disalahgunakan sebagai batu loncatan (pivoting) ke segmen jaringan internal lain.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.20"],
    remediationCommand:
      "echo 'net.ipv4.ip_forward = 0' >> /etc/sysctl.d/99-guardians-hardening.conf && sysctl -w net.ipv4.ip_forward=0",
  });

  // 9. CIS 3.2.8: TCP SYN Cookies
  const synCookies = matchConfigValue(snapshot, "net\\.ipv4\\.tcp_syncookies");
  controls.push({
    controlId: "CIS-LNX-3.2.8",
    title: "Aktifkan Proteksi SYN Flood (tcp_syncookies = 1)",
    category: "kernel",
    status: synCookies === "1" ? "pass" : synCookies === "0" ? "fail" : "warn",
    severity: "high",
    evidence: synCookies
      ? `net.ipv4.tcp_syncookies = ${synCookies}`
      : "Parameter net.ipv4.tcp_syncookies tidak ditemukan.",
    remediation: "Set `net.ipv4.tcp_syncookies = 1` dan jalankan `sysctl -p`.",
    businessImpact:
      "Melindungi ketersediaan layanan publik dari serangan banjir koneksi (DoS SYN Flood).",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.20", "SPBE / BSSN"],
    remediationCommand:
      "echo 'net.ipv4.tcp_syncookies = 1' >> /etc/sysctl.d/99-guardians-hardening.conf && sysctl -w net.ipv4.tcp_syncookies=1",
  });

  // 10. CIS 3.2.2: Ignore ICMP Redirects
  const acceptRedirects = matchConfigValue(
    snapshot,
    "net\\.ipv4\\.conf\\.all\\.accept_redirects",
  );
  controls.push({
    controlId: "CIS-LNX-3.2.2",
    title: "Tolak ICMP Redirect untuk Cegah Pembajakan Rute",
    category: "kernel",
    status:
      acceptRedirects === "0" ? "pass" : acceptRedirects === "1" ? "fail" : "warn",
    severity: "medium",
    evidence: acceptRedirects
      ? `net.ipv4.conf.all.accept_redirects = ${acceptRedirects}`
      : "Parameter net.ipv4.conf.all.accept_redirects tidak tercantum.",
    remediation:
      "Set `net.ipv4.conf.all.accept_redirects = 0` di `/etc/sysctl.d/99-hardening.conf`.",
    businessImpact:
      "Mencegah penyerang di jaringan lokal membelokkan lalu lintas data (Man-in-the-Middle).",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.20"],
    remediationCommand:
      "echo 'net.ipv4.conf.all.accept_redirects = 0' >> /etc/sysctl.d/99-guardians-hardening.conf && sysctl -w net.ipv4.conf.all.accept_redirects=0",
  });

  // 11. CIS 1.5.2: Kernel ASLR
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
    businessImpact:
      "Mempersulit eksploitasi celah memori (buffer overflow) untuk mengambil alih sistem.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.9"],
    remediationCommand:
      "echo 'kernel.randomize_va_space = 2' >> /etc/sysctl.d/99-guardians-hardening.conf && sysctl -w kernel.randomize_va_space=2",
  });

  // 12. CIS 1.5.5: Kernel dmesg_restrict
  const dmesgRestrict = matchConfigValue(snapshot, "kernel\\.dmesg_restrict");
  controls.push({
    controlId: "CIS-LNX-1.5.5",
    title: "Batasi Akses Log Kernel dmesg Hanya untuk Admin (dmesg_restrict = 1)",
    category: "logging",
    status:
      dmesgRestrict === "1" ? "pass" : dmesgRestrict === "0" ? "fail" : "warn",
    severity: "low",
    evidence: dmesgRestrict
      ? `kernel.dmesg_restrict = ${dmesgRestrict}`
      : "Parameter kernel.dmesg_restrict tidak tercantum.",
    remediation: "Set `kernel.dmesg_restrict = 1` di `/etc/sysctl.d/99-hardening.conf`.",
    businessImpact:
      "Mencegah pengguna non-admin membaca alamat memori sensitif dari buffer kernel.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.9"],
    remediationCommand:
      "echo 'kernel.dmesg_restrict = 1' >> /etc/sysctl.d/99-guardians-hardening.conf && sysctl -w kernel.dmesg_restrict=1",
  });

  // 13. CIS 3.5.1: Host Firewall Active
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
    remediation:
      "Aktifkan UFW (`ufw default deny incoming && ufw allow ssh && ufw enable`).",
    businessImpact:
      "Tanpa firewall host, seluruh port layanan internal terekspos bebas terhadap pemindaian dan pergerakan lateral.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.20", "SPBE / BSSN"],
    remediationCommand: "ufw default deny incoming && ufw default allow outgoing && ufw allow OpenSSH && ufw --force enable",
  });

  // 14. CIS 2.3.1: Insecure legacy services
  const insecureServices = ["telnet", "rsh-server", "vsftpd", "ftp"].filter((svc) =>
    new RegExp(`\\b${svc}\\b`, "i").test(lower),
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
    businessImpact:
      "Protokol tanpa enkripsi mengirim kata sandi dalam bentuk teks terbuka yang mudah disadap.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.24", "SPBE / BSSN"],
    remediationCommand:
      "systemctl disable --now telnet.socket vsftpd 2>/dev/null || true",
  });

  // 15. CIS 5.4.1.1: Password Max Days
  const passMaxRaw = matchConfigValue(snapshot, "PASS_MAX_DAYS");
  const passMax = passMaxRaw ? Number(passMaxRaw) : NaN;
  controls.push({
    controlId: "CIS-LNX-5.4.1.1",
    title: "Batasi Masa Berlaku Kata Sandi Lokal (PASS_MAX_DAYS <= 90)",
    category: "auth",
    status:
      !Number.isNaN(passMax) && passMax > 0 && passMax <= 90
        ? "pass"
        : !Number.isNaN(passMax)
          ? "fail"
          : "warn",
    severity: "medium",
    evidence: passMaxRaw
      ? `PASS_MAX_DAYS ${passMaxRaw}`
      : "Kebijakan rotasi kata sandi PASS_MAX_DAYS (/etc/login.defs) tidak tercantum.",
    remediation: "Set `PASS_MAX_DAYS 90` di `/etc/login.defs`.",
    businessImpact:
      "Mengurangi risiko kredensial lama yang pernah bocor tetap dapat digunakan tanpa batas waktu.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.5", "SPBE / BSSN"],
    remediationCommand:
      "sed -i 's/^PASS_MAX_DAYS.*/PASS_MAX_DAYS   90/' /etc/login.defs",
  });

  return controls;
}

function evaluateWindowsControls(
  snapshot: string,
  assetProfile: AssetProfile,
): CisControlFinding[] {
  const controls: CisControlFinding[] = [];

  // 1. CIS 18.3.1: Disable SMBv1
  const smb1Disabled =
    /smb1protocol\s*[:=]\s*false|smb1\s*[:=]\s*(0|false|disabled|notpresent)/i.test(snapshot);
  const smb1Enabled =
    /smb1protocol\s*[:=]\s*true|smb1\s*[:=]\s*(1|true|enabled)/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-18.3.1",
    title: "Nonaktifkan Protokol SMBv1 (Anti-Ransomware EternalBlue)",
    category: "windows_policy",
    status: smb1Disabled ? "pass" : smb1Enabled ? "fail" : "warn",
    severity: "critical",
    evidence: smb1Disabled
      ? "SMBv1 terkonfigurasi nonaktif."
      : smb1Enabled
        ? "SMBv1 terdeteksi AKTIF (rentan EternalBlue/ransomware jaringan)."
        : "Status SMBv1 tidak ditemukan dalam snapshot.",
    remediation:
      "Jalankan `Set-SmbServerConfiguration -EnableSMB1Protocol $false -Force` atau nonaktifkan fitur SMB1Protocol.",
    businessImpact:
      "Celah utama penyebaran cepat ransomware (seperti WannaCry) antar komputer pegawai di jaringan kantor.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.7", "SPBE / BSSN"],
    remediationCommand:
      "Set-SmbServerConfiguration -EnableSMB1Protocol $false -Force; Disable-WindowsOptionalFeature -Online -FeatureName SMB1Protocol -NoRestart",
  });

  // 2. CIS 18.9.47: Microsoft Defender Real-Time Protection
  const defenderOn =
    /realtimeprotectionenabled\s*[:=]\s*true|defender.*enabled/i.test(snapshot) ||
    (/windefendstart\s*[:=]\s*2/i.test(snapshot) &&
      !/disablerealtimemonitoring\s*[:=]\s*1/i.test(snapshot));
  const defenderOff =
    /realtimeprotectionenabled\s*[:=]\s*false|defender.*disabled|disablerealtimemonitoring\s*[:=]\s*1|windefendstart\s*[:=]\s*4/i.test(
      snapshot,
    );
  controls.push({
    controlId: "CIS-WIN-18.9.47",
    title: "Aktifkan Microsoft Defender Real-Time Protection",
    category: "endpoint",
    status: defenderOff ? "fail" : defenderOn ? "pass" : "warn",
    severity: "critical",
    evidence: defenderOff
      ? "Microsoft Defender Real-Time Protection NONAKTIF."
      : defenderOn
        ? "Microsoft Defender Real-Time Protection aktif (layanan WinDefend berjalan)."
        : "Status Microsoft Defender tidak tercantum dalam snapshot.",
    remediation:
      "Aktifkan melalui GPO atau `Set-MpPreference -DisableRealtimeMonitoring $false`.",
    businessImpact:
      "Tanpa proteksi real-time, lampiran malware atau skrip berbahaya dapat berjalan bebas di perangkat pegawai.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.7", "SPBE / BSSN"],
    remediationCommand: "Set-MpPreference -DisableRealtimeMonitoring $false",
  });

  // 3. CIS 9.1.1: Windows Defender Firewall Profiles (supports both PowerShell cmdlet & Registry HKLM)
  const fwDomain = matchConfigValue(snapshot, "FirewallDomain");
  const fwPrivate = matchConfigValue(snapshot, "FirewallPrivate");
  const fwPublic = matchConfigValue(snapshot, "FirewallPublic");
  const registryProfiles = [fwDomain, fwPrivate, fwPublic].filter((v) => v !== null);
  const fwRegistryDisabled = registryProfiles.some((v) => v === "0" || /^false$/i.test(v));
  const fwRegistryAllOn =
    registryProfiles.length >= 2 &&
    registryProfiles.every((v) => v === "1" || /^true$/i.test(v));

  const fwDisabled =
    fwRegistryDisabled ||
    /firewall(?:domain|private|public|profiles?|enabled)?\s*[:=]\s*(false|off|disabled)|enabled\s*:\s*false/i.test(
      snapshot,
    );
  const fwEnabled =
    fwRegistryAllOn ||
    /firewall(?:\s*profiles?|domain|private|public|enabled|all)?\s*[:=]\s*(?:all\s+)?(true|on|enabled)/i.test(
      snapshot,
    );
  controls.push({
    controlId: "CIS-WIN-9.1.1",
    title: "Aktifkan Windows Defender Firewall (Domain, Private & Public)",
    category: "firewall",
    status: fwDisabled ? "fail" : fwEnabled ? "pass" : "warn",
    severity: "critical",
    evidence: fwDisabled
      ? `Minimal satu profil Windows Firewall NONAKTIF (Domain=${fwDomain ?? "?"}, Private=${fwPrivate ?? "?"}, Public=${fwPublic ?? "?"}).`
      : fwRegistryAllOn
        ? `Seluruh 3 profil Windows Firewall AKTIF (Domain=${fwDomain}, Private=${fwPrivate}, Public=${fwPublic}).`
        : fwEnabled
          ? "Seluruh profil Windows Firewall terdeteksi aktif."
          : "Status profil Windows Firewall tidak tercantum dalam snapshot.",
    remediation:
      "Aktifkan seluruh profil firewall melalui `Set-NetFirewallProfile -Profile Domain,Private,Public -Enabled True`.",
    businessImpact:
      "Komputer tanpa firewall terbuka terhadap pemindaian port dan serangan pergerakan lateral di jaringan Wi-Fi/LAN.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.20", "SPBE / BSSN"],
    remediationCommand:
      "Set-NetFirewallProfile -Profile Domain,Private,Public -Enabled True",
  });

  // 4. CIS 18.9.10: BitLocker Disk Encryption (Crucial for Employee Laptops!)
  const bitlockerOn =
    /bitlocker(?:protectionstatus|status)?\s*[:=]\s*(on|1|fullyencrypted|protected|enabled)|protection\s+status\s*:\s*protection\s+on/i.test(
      snapshot,
    );
  const bitlockerOff =
    /bitlocker(?:protectionstatus|status)?\s*[:=]\s*(off|0|fullydecrypted|disabled|unprotected)|protection\s+status\s*:\s*protection\s+off/i.test(
      snapshot,
    );
  const bitlockerAdminNeeded =
    /bitlocker.*(accessdenied|admin_required|requires_admin)/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-18.9.10",
    title: "Aktifkan Enkripsi Disk BitLocker pada Drive Sistem (C:)",
    category: "endpoint",
    status: bitlockerOn ? "pass" : bitlockerOff ? "fail" : "warn",
    severity: assetProfile === "workstation" ? "critical" : "high",
    evidence: bitlockerOn
      ? "Enkripsi disk BitLocker terdeteksi AKTIF melindungi drive sistem."
      : bitlockerOff
        ? "Drive sistem belum terenkripsi BitLocker (Protection Off)."
        : bitlockerAdminNeeded
          ? "Status BitLocker belum terbaca (jalankan collector sebagai Administrator untuk verifikasi penuh)."
          : "Status enkripsi BitLocker tidak disertakan dalam snapshot.",
    remediation:
      "Aktifkan BitLocker Drive Encryption pada drive C: dan simpan Recovery Key di vault IT instansi.",
    businessImpact:
      assetProfile === "workstation"
        ? "Jika laptop pegawai hilang atau dicuri, seluruh dokumen dinas di harddisk dapat dibaca bebas tanpa enkripsi BitLocker."
        : "Melindungi data sensitif pada disk server dari akses fisik ilegal saat pemeliharaan atau pelepasan perangkat.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.24", "SPBE / BSSN"],
    remediationCommand:
      "Enable-BitLocker -MountPoint 'C:' -EncryptionMethod XtsAes256 -UsedSpaceOnly -RecoveryPasswordProtector",
  });

  // 5. CIS 18.9.65: RDP NLA (or RDP Disabled = Pass!)
  const rdpDisabled = /fdenytsconnections\s*[:=]\s*1|rdp\s*[:=]\s*disabled/i.test(snapshot);
  const nlaEnabled = /userauthentication\s*[=:]\s*1|nla\s*[:=]\s*(enabled|true|1)/i.test(snapshot);
  const nlaDisabled = /userauthentication\s*[=:]\s*0|nla\s*[:=]\s*(disabled|false|0)/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-18.9.65",
    title: "Wajibkan Network Level Authentication (NLA) atau Nonaktifkan RDP",
    category: "windows_policy",
    status: rdpDisabled || nlaEnabled ? "pass" : nlaDisabled ? "fail" : "warn",
    severity: "high",
    evidence: rdpDisabled
      ? "Remote Desktop (RDP) dinonaktifkan (fDenyTSConnections = 1), permukaan serangan minimal."
      : nlaEnabled
        ? "RDP NLA aktif (UserAuthentication = 1)."
        : nlaDisabled
          ? "RDP NLA NONAKTIF (rentan brute-force & celah pra-autentikasi RDP)."
          : "Konfigurasi RDP / NLA tidak ditemukan dalam snapshot.",
    remediation:
      "Nonaktifkan RDP pada laptop pegawai jika tidak dipakai, atau wajibkan NLA (`UserAuthentication = 1`).",
    businessImpact:
      "Layanan Remote Desktop tanpa NLA merupakan target favorit kelompok ransomware untuk masuk ke jaringan instansi.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.5", "SPBE / BSSN"],
    remediationCommand:
      "Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server\\WinStations\\RDP-Tcp' -Name 'UserAuthentication' -Value 1",
  });

  // 6. CIS 1.1.4: Minimum Password Length >= 12 (supports both MinimumPasswordLength and `net accounts`)
  const minLenRaw =
    matchConfigValue(snapshot, "MinimumPasswordLength") ??
    matchConfigValue(snapshot, "Minimum\\s+password\\s+length");
  const minLen = minLenRaw ? Number(minLenRaw) : NaN;
  const minLenRestricted = /minimumpasswordlength_status\s*[:=]\s*admin_or_hellopin/i.test(
    snapshot,
  );
  controls.push({
    controlId: "CIS-WIN-1.1.4",
    title: "Kebijakan Panjang Kata Sandi Minimal >= 12 Karakter",
    category: "auth",
    status:
      !Number.isNaN(minLen) && minLen >= 12
        ? "pass"
        : !Number.isNaN(minLen)
          ? "fail"
          : "warn",
    severity: "high",
    evidence: minLenRaw
      ? `MinimumPasswordLength = ${minLenRaw} karakter`
      : minLenRestricted
        ? "Memerlukan Klik Kanan -> Run as Administrator pada scanner untuk membaca kebijakan net accounts (atau perangkat memakai Windows Hello PIN)."
        : "MinimumPasswordLength tidak tercantum dalam policy snapshot.",
    remediation:
      "Atur Password Policy Minimum password length minimal 12-14 karakter melalui GPO atau `net accounts /minpwlen:12`.",
    businessImpact:
      "Kata sandi pendek (< 12 karakter) mudah dipecahkan dalam hitungan menit bila hash kredensial bocor.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.5", "SPBE / BSSN"],
    remediationCommand: "net accounts /minpwlen:12",
  });

  // 7. CIS 2.3.17: User Account Control (UAC) Enabled
  const uacEnabled = /enablelua\s*[:=]\s*1|uac\s*[:=]\s*(enabled|true|on)/i.test(snapshot);
  const uacDisabled = /enablelua\s*[:=]\s*0|uac\s*[:=]\s*(disabled|false|off)/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-2.3.17",
    title: "Aktifkan User Account Control (UAC EnableLUA = 1)",
    category: "endpoint",
    status: uacEnabled ? "pass" : uacDisabled ? "fail" : "warn",
    severity: "high",
    evidence: uacEnabled
      ? "UAC aktif (EnableLUA = 1)."
      : uacDisabled
        ? "UAC NONAKTIF (EnableLUA = 0): aplikasi dapat meminta hak Admin diam-diam."
        : "Konfigurasi UAC (EnableLUA) tidak tercantum dalam snapshot.",
    remediation:
      "Aktifkan UAC pada registry `EnableLUA = 1` dan `ConsentPromptBehaviorAdmin = 2`.",
    businessImpact:
      "Tanpa UAC, malware yang tidak sengaja diklik pegawai langsung mendapat hak Administrator penuh.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.2", "SPBE / BSSN"],
    remediationCommand:
      "Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' -Name 'EnableLUA' -Value 1",
  });

  // 8. CIS 2.3.1.1: Guest Account Disabled
  const guestDisabled =
    /enableguestaccount\s*[:=]\s*0|guestaccountenabled\s*[:=]\s*false|guest\s*[:=]\s*(disabled|false|no)|account\s+active\s+no/i.test(
      snapshot,
    );
  const guestEnabled =
    /enableguestaccount\s*[:=]\s*1|guestaccountenabled\s*[:=]\s*true|guest\s*[:=]\s*(enabled|true|yes)|account\s+active\s+yes/i.test(
      snapshot,
    );
  const guestRestricted = /guestaccount_status\s*[:=]\s*admin_required/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-2.3.1.1",
    title: "Pastikan Akun Guest Lokal Dinonaktifkan",
    category: "auth",
    status: guestDisabled ? "pass" : guestEnabled ? "fail" : "warn",
    severity: "medium",
    evidence: guestDisabled
      ? "Akun Guest terverifikasi nonaktif."
      : guestEnabled
        ? "Akun Guest terdeteksi AKTIF."
        : guestRestricted
          ? "Jalankan scanner dengan Run as Administrator untuk memverifikasi status akun Guest."
          : "Status akun Guest tidak tercantum dalam snapshot.",
    remediation: "Nonaktifkan akun Guest melalui `Disable-LocalUser -Name 'Guest'`.",
    businessImpact:
      "Mencegah akses anonim tanpa pertanggungjawaban identitas ke perangkat maupun folder berbagi.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.2"],
    remediationCommand: "Disable-LocalUser -Name 'Guest'",
  });

  // 9. CIS 18.5.4: Disable LLMNR (NTLM Relay / Responder protection on office LAN)
  const llmnrDisabled =
    /enablemulticast\s*[:=]\s*0|llmnr\s*[:=]\s*(disabled|false|0)/i.test(snapshot);
  const llmnrEnabled =
    /enablemulticast\s*[:=]\s*1|llmnr\s*[:=]\s*(enabled|true|1)/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-18.5.4",
    title: "Nonaktifkan Protokol LLMNR (Cegah Pencurian Hash NTLM di LAN)",
    category: "windows_policy",
    status: llmnrDisabled ? "pass" : llmnrEnabled ? "fail" : "warn",
    severity: "medium",
    evidence: llmnrDisabled
      ? "LLMNR dinonaktifkan (EnableMulticast = 0)."
      : llmnrEnabled
        ? "LLMNR masih aktif (rentan serangan spoofing jaringan lokal seperti Responder)."
        : "Kebijakan LLMNR (EnableMulticast) belum ditetapkan eksplisit.",
    remediation:
      "Atur GPO Turn off multicast name resolution (`EnableMulticast = 0`).",
    businessImpact:
      "Mencegah penyerang di jaringan Wi-Fi/LAN kantor menyadap hash login Windows pegawai.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.20"],
    remediationCommand:
      "New-Item -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -Force | Out-Null; Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -Name 'EnableMulticast' -Type DWord -Value 0",
  });

  // 10. CIS 18.9.95: PowerShell ScriptBlock Logging
  const psLogOn =
    /enablescriptblocklogging\s*[:=]\s*1|scriptblocklogging\s*[:=]\s*(enabled|true|1)/i.test(
      snapshot,
    );
  const psLogOff =
    /enablescriptblocklogging\s*[:=]\s*0|scriptblocklogging\s*[:=]\s*(disabled|false|0)/i.test(
      snapshot,
    );
  controls.push({
    controlId: "CIS-WIN-18.9.95",
    title: "Aktifkan PowerShell ScriptBlock Logging untuk Jejak Forensik",
    category: "logging",
    status: psLogOn ? "pass" : psLogOff ? "fail" : "warn",
    severity: "medium",
    evidence: psLogOn
      ? "PowerShell ScriptBlock Logging aktif (EnableScriptBlockLogging = 1)."
      : psLogOff
        ? "PowerShell ScriptBlock Logging NONAKTIF."
        : "Konfigurasi PowerShell ScriptBlock Logging belum tercantum.",
    remediation:
      "Aktifkan Turn on PowerShell Script Block Logging (`EnableScriptBlockLogging = 1`).",
    businessImpact:
      "Membantu tim SOC mendeteksi serangan fileless malware yang memanfaatkan skrip PowerShell tersembunyi.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.15", "SPBE / BSSN"],
    remediationCommand:
      "New-Item -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\PowerShell\\ScriptBlockLogging' -Force | Out-Null; Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\PowerShell\\ScriptBlockLogging' -Name 'EnableScriptBlockLogging' -Type DWord -Value 1",
  });

  // 11. CIS 18.9.47.2: App & Browser Control (PUA Protection - matches Windows Security)
  const puaOn = /puaprotection\s*[:=]\s*(1|enabled|true)/i.test(snapshot);
  const puaOff = /puaprotection\s*[:=]\s*(0|disabled|false)/i.test(snapshot);
  controls.push({
    controlId: "CIS-WIN-18.9.47.2",
    title: "App & Browser Control: Aktifkan Proteksi Aplikasi Tidak Diinginkan (PUA)",
    category: "endpoint",
    status: puaOn ? "pass" : puaOff ? "fail" : "warn",
    severity: "medium",
    evidence: puaOn
      ? "Proteksi PUA (Potentially Unwanted App) aktif (PUAProtection = 1)."
      : puaOff
        ? "Proteksi PUA NONAKTIF (PUAProtection = 0), sesuai peringatan App & browser control Windows Security."
        : "Status PUA Protection tidak tercantum dalam snapshot.",
    remediation:
      "Aktifkan Reputation-based protection di Windows Security atau jalankan `Set-MpPreference -PUAProtection Enabled`.",
    businessImpact:
      "Aplikasi adware, bundler berbahaya, atau tool mencurigakan dari browser tidak diblokir otomatis saat diunduh pegawai.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.7", "SPBE / BSSN"],
    remediationCommand: "Set-MpPreference -PUAProtection Enabled",
  });

  // 12. CIS 18.8.5: Device Security - Memory Integrity / Core Isolation (HVCI)
  const hvciOn = /memoryintegrity\s*[:=]\s*(1|enabled|true)|hvci\s*[:=]\s*(1|enabled|true)/i.test(
    snapshot,
  );
  const hvciOff = /memoryintegrity\s*[:=]\s*(0|disabled|false)|hvci\s*[:=]\s*(0|disabled|false)/i.test(
    snapshot,
  );
  controls.push({
    controlId: "CIS-WIN-18.8.5",
    title: "Device Security: Aktifkan Memory Integrity / Core Isolation (HVCI)",
    category: "endpoint",
    status: hvciOn ? "pass" : hvciOff ? "fail" : "warn",
    severity: "high",
    evidence: hvciOn
      ? "Core Isolation Memory Integrity (HVCI) aktif (MemoryIntegrity = 1)."
      : hvciOff
        ? "Memory Integrity NONAKTIF (MemoryIntegrity = 0), sesuai peringatan Device security Windows Security."
        : "Status Memory Integrity (HVCI) tidak tercantum dalam snapshot.",
    remediation:
      "Buka Windows Security -> Device security -> Core isolation details -> aktifkan Memory integrity lalu restart.",
    businessImpact:
      "Tanpa Memory Integrity (HVCI), malware tingkat kernel lebih mudah menyuntikkan kode berbahaya ke proses inti Windows.",
    complianceRefs: ["CIS Benchmark", "ISO 27001 A.8.9", "SPBE / BSSN"],
    remediationCommand:
      "Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity' -Name 'Enabled' -Type DWord -Value 1",
  });

  return controls;
}

function buildExecutiveBrief(
  osFamily: OsFamily,
  assetProfile: AssetProfile,
  hostname: string,
  complianceScore: number,
  riskLevel: OsHardeningReport["riskLevel"],
  controls: CisControlFinding[],
  cveFindings: PackageVulnHit[],
): ExecutiveBrief {
  const targetLabel =
    assetProfile === "workstation" ? "Komputer Pegawai" : "Server Instansi";

  // Projected score if all failed/warn CIS controls are remediated via approved HITL script
  const cvePenalty =
    cveFindings.length > 0 ? Math.min(25, cveFindings.length * 8) : 0;
  const projectedScoreAfterHardening = Math.max(
    complianceScore,
    Math.min(100, 100 - Math.round(cvePenalty * 0.4)),
  );
  const scoreGain = Math.max(0, projectedScoreAfterHardening - complianceScore);

  const readinessStatus: ExecutiveBrief["readinessStatus"] =
    riskLevel === "critical" || complianceScore < 50
      ? "kritis_belum_layak"
      : riskLevel === "high" || complianceScore < 80
        ? "perlu_perbaikan"
        : "siap_operasi";

  const readinessLabel =
    readinessStatus === "kritis_belum_layak"
      ? "KRITIS - BELUM LAYAK OPERASI"
      : readinessStatus === "perlu_perbaikan"
        ? "PERLU PERBAIKAN TERJADWAL"
        : "PATUH / SIAP AUDIT";

  const failedControls = controls.filter((c) => c.status === "fail");
  const warnControls = controls.filter((c) => c.status === "warn");

  const headline =
    readinessStatus === "kritis_belum_layak"
      ? `${targetLabel} ${hostname} (${osFamily.toUpperCase()}) memiliki ${failedControls.length} celah konfigurasi gagal dan ${cveFindings.length} temuan CVE; perbaikan prioritas diperlukan sebelum operasional penuh.`
      : readinessStatus === "perlu_perbaikan"
        ? `${targetLabel} ${hostname} telah memenuhi sebagian standar CIS (${complianceScore}/100), namun masih memerlukan penguatan pada ${failedControls.length + warnControls.length} kontrol.`
        : `${targetLabel} ${hostname} memenuhi mayoritas kontrol CIS Benchmark (${complianceScore}/100) dengan postur keamanan siap audit.`;

  const severityRank: Record<CisControlFinding["severity"], number> = {
    critical: 4,
    high: 3,
    medium: 2,
    low: 1,
  };

  const prioritizedIssues = [...controls]
    .filter((c) => c.status !== "pass")
    .sort((a, b) => {
      const statusWeightA = a.status === "fail" ? 10 : 0;
      const statusWeightB = b.status === "fail" ? 10 : 0;
      return (
        statusWeightB +
        severityRank[b.severity] -
        (statusWeightA + severityRank[a.severity])
      );
    });

  const topBusinessRisks = prioritizedIssues
    .slice(0, 3)
    .map((c) => `[${c.controlId}] ${c.businessImpact}`);

  if (cveFindings.length > 0 && topBusinessRisks.length < 3) {
    topBusinessRisks.push(
      `[OSV CVE] Ditemukan ${cveFindings.length} kerentanan paket perangkat lunak yang memerlukan pembaruan patch segera.`,
    );
  }

  const standards = ["CIS Benchmark", "ISO 27001", "SPBE / BSSN"];
  const standardsCoverage: StandardComplianceCoverage[] = standards.map((std) => {
    const matched = controls.filter((c) =>
      c.complianceRefs.some((ref) => ref.startsWith(std)),
    );
    const passed = matched.filter((c) => c.status === "pass").length;
    const total = matched.length;
    return {
      standard: std === "ISO 27001" ? "ISO/IEC 27001:2022 A.8" : std,
      passed,
      total,
      percent: total > 0 ? Math.round((passed / total) * 100) : 100,
    };
  });

  return {
    readinessStatus,
    readinessLabel,
    headline,
    projectedScoreAfterHardening,
    scoreGain,
    topBusinessRisks,
    standardsCoverage,
  };
}

function buildRemediationScript(
  osFamily: OsFamily,
  hostname: string,
  controls: CisControlFinding[],
): RemediationScriptBundle {
  const safeHost = hostname.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 48) || "host";
  const actionable = controls.filter(
    (c) => c.status !== "pass" && Boolean(c.remediationCommand),
  );

  if (osFamily === "linux") {
    const lines = [
      "#!/usr/bin/env bash",
      "# =============================================================================",
      `# GUARDIANS OS Hardening Remediation Script (Linux) - Host: ${safeHost}`,
      "# WAJIB: Ajukan & dapatkan persetujuan HITL Pimpinan sebelum eksekusi!",
      "# Jalankan dengan hak sudo/root setelah backup konfigurasi /etc/ssh & /etc/sysctl.d",
      "# =============================================================================",
      "set -euo pipefail",
      "",
      "mkdir -p /etc/sysctl.d",
      "cp -a /etc/ssh/sshd_config /etc/ssh/sshd_config.guardians.bak 2>/dev/null || true",
      "",
    ];

    if (actionable.length === 0) {
      lines.push("echo '[OK] Seluruh kontrol CIS yang diaudit sudah berstatus PASS.'");
    } else {
      for (const ctrl of actionable) {
        lines.push(`# [${ctrl.controlId}] (${ctrl.status.toUpperCase()} / ${ctrl.severity.toUpperCase()}) ${ctrl.title}`);
        lines.push(ctrl.remediationCommand ?? "");
        lines.push("");
      }
      lines.push("# Validasi sintaks SSH & muat ulang layanan dengan aman");
      lines.push("sshd -t && systemctl reload sshd || systemctl reload ssh || true");
      lines.push("sysctl --system >/dev/null 2>&1 || true");
      lines.push("echo '[SELESAI] Hardening diterapkan. Jalankan ulang snapshot GUARDIANS untuk verifikasi.'");
    }

    const content = lines.join("\n");
    return {
      fileName: `guardians-remediate-${safeHost}.sh`,
      language: "bash",
      controlCount: actionable.length,
      lineCount: lines.length,
      content,
    };
  }

  const lines = [
    "# =============================================================================",
    `# GUARDIANS OS Hardening Remediation Script (Windows PowerShell) - Host: ${safeHost}`,
    "# WAJIB: Ajukan & dapatkan persetujuan HITL Pimpinan sebelum eksekusi!",
    "# Jalankan pada PowerShell (Run as Administrator) setelah uji di perangkat pilot.",
    "# =============================================================================",
    "$ErrorActionPreference = 'Stop'",
    "",
  ];

  if (actionable.length === 0) {
    lines.push("Write-Host '[OK] Seluruh kontrol CIS Windows sudah berstatus PASS.' -ForegroundColor Green");
  } else {
    for (const ctrl of actionable) {
      lines.push(`# [${ctrl.controlId}] (${ctrl.status.toUpperCase()} / ${ctrl.severity.toUpperCase()}) ${ctrl.title}`);
      lines.push(ctrl.remediationCommand ?? "");
      lines.push("");
    }
    lines.push(
      "Write-Host '[SELESAI] Hardening Windows diterapkan. Jalankan ulang collector GUARDIANS untuk verifikasi.' -ForegroundColor Cyan",
    );
  }

  const content = lines.join("\n");
  return {
    fileName: `guardians-remediate-${safeHost}.ps1`,
    language: "powershell",
    controlCount: actionable.length,
    lineCount: lines.length,
    content,
  };
}

async function querySingleOsvPackage(
  pkg: { name: string; version: string; ecosystem: string },
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<PackageVulnHit[]> {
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

    if (!res.ok) return [];

    const data = (await res.json()) as {
      vulns?: Array<{
        id?: string;
        summary?: string;
        aliases?: string[];
      }>;
    };

    const hits: PackageVulnHit[] = [];
    for (const vuln of (data.vulns ?? []).slice(0, 5)) {
      if (!vuln.id) continue;
      hits.push({
        packageName: pkg.name,
        version: pkg.version,
        ecosystem: pkg.ecosystem,
        vulnId: vuln.id,
        summary: vuln.summary ?? "Kerentanan terdaftar di basis data OSV.dev.",
        aliases: Array.isArray(vuln.aliases) ? vuln.aliases : [],
        referenceUrl: `https://osv.dev/vulnerability/${encodeURIComponent(vuln.id)}`,
      });
    }
    return hits;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function queryOsvVulnerabilities(
  packages: Array<{ name: string; version: string; ecosystem: string }>,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ hits: PackageVulnHit[]; queried: boolean }> {
  if (packages.length === 0) {
    return { hits: [], queried: false };
  }

  const results = await Promise.all(
    packages.map((pkg) => querySingleOsvPackage(pkg, fetchImpl, timeoutMs)),
  );

  return {
    hits: results.flat(),
    queried: true,
  };
}

const KNOWN_PORT_CATALOG: Record<
  number,
  { service: string; risk: ExposedPortFinding["risk"]; recommendation: string }
> = {
  21: {
    service: "FTP (Cleartext)",
    risk: "critical",
    recommendation: "Tutup port 21 FTP dan ganti dengan SFTP (SSH).",
  },
  22: {
    service: "SSH",
    risk: "low",
    recommendation: "Pastikan hanya SSH Key yang diizinkan dan dibatasi firewall.",
  },
  23: {
    service: "Telnet (Cleartext)",
    risk: "critical",
    recommendation: "Matikan layanan Telnet segera karena kata sandi terkirim tanpa enkripsi.",
  },
  80: {
    service: "HTTP Web",
    risk: "low",
    recommendation: "Arahkan otomatis ke HTTPS (443) jika ini layanan web publik.",
  },
  135: {
    service: "Windows RPC Endpoint Mapper",
    risk: "medium",
    recommendation: "Pastikan Windows Firewall aktif agar port 135 tidak dapat diakses dari luar LAN.",
  },
  139: {
    service: "NetBIOS Session",
    risk: "medium",
    recommendation: "Nonaktifkan NetBIOS over TCP/IP bila tidak diperlukan.",
  },
  443: {
    service: "HTTPS TLS",
    risk: "low",
    recommendation: "Gunakan minimal TLS 1.2/1.3.",
  },
  445: {
    service: "SMB File Sharing",
    risk: "high",
    recommendation: "Blokir port 445 pada profil Wi-Fi publik dan pastikan SMBv1 nonaktif.",
  },
  2375: {
    service: "Docker Daemon Tanpa TLS",
    risk: "critical",
    recommendation: "Segera ikat Docker ke unix socket atau 127.0.0.1.",
  },
  3306: {
    service: "MySQL / MariaDB",
    risk: "high",
    recommendation: "Ikat database ke 127.0.0.1 agar tidak terekspos ke jaringan.",
  },
  3389: {
    service: "Remote Desktop (RDP)",
    risk: "high",
    recommendation: "Nonaktifkan RDP jika tidak digunakan, atau wajibkan VPN + NLA.",
  },
  5432: {
    service: "PostgreSQL",
    risk: "high",
    recommendation: "Batasi listen_addresses ke localhost atau subnet aplikasi saja.",
  },
  5900: {
    service: "VNC Remote Screen",
    risk: "critical",
    recommendation: "Tutup akses langsung port 5900 dan lewatkan melalui tunnel terenkripsi.",
  },
  6379: {
    service: "Redis In-Memory Store",
    risk: "critical",
    recommendation: "Ikat Redis ke 127.0.0.1 dan wajibkan autentikasi requirepass/ACL.",
  },
};

function parseExposedTcpPorts(snapshot: string): ExposedPortFinding[] {
  const raw = matchConfigValue(snapshot, "ExposedTcpPorts");
  if (!raw || /^none$/i.test(raw)) return [];

  const uniquePorts = Array.from(
    new Set(
      raw
        .split(",")
        .map((token) => Number(token.trim()))
        .filter((n) => Number.isInteger(n) && n > 0 && n <= 65535),
    ),
  ).sort((a, b) => a - b);

  return uniquePorts.slice(0, 24).map((port) => {
    const known = KNOWN_PORT_CATALOG[port];
    if (known) {
      return {
        port,
        service: known.service,
        risk: known.risk,
        recommendation: known.recommendation,
      };
    }
    return {
      port,
      service: "Layanan TCP Aktif",
      risk: port < 1024 ? "medium" : "low",
      recommendation:
        "Verifikasi proses pemilik port ini dan pastikan dibatasi oleh host firewall.",
    };
  });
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
      ? evaluateLinuxControls(input.configSnapshot, input.assetProfile)
      : evaluateWindowsControls(input.configSnapshot, input.assetProfile);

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
    complianceScore = Math.max(
      0,
      complianceScore - Math.min(25, osvResult.hits.length * 8),
    );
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

  const sourcesUsed = [
    `cis_benchmark_${input.osFamily}_rule_engine`,
    `asset_profile_${input.assetProfile}`,
  ];
  if (osvResult.queried) {
    sourcesUsed.push("osv_dev_cve_api");
  }

  const executiveBrief = buildExecutiveBrief(
    input.osFamily,
    input.assetProfile,
    input.hostname,
    complianceScore,
    riskLevel,
    controls,
    osvResult.hits,
  );

  const remediationScript = buildRemediationScript(
    input.osFamily,
    input.hostname,
    controls,
  );

const SUSPICIOUS_STARTUP_RULES: Array<{ regex: RegExp; reason: string }> = [
  { regex: /powershell(?:\.exe)?\b.*(?:-enc|-encodedcommand|-w\s+hidden|-nop)/i, reason: "Menjalankan PowerShell tersembunyi/encoded saat startup (MITRE T1547.001)." },
  { regex: /\b(?:mshta|wscript|cscript|regsvr32|rundll32|certutil|bitsadmin)\b/i, reason: "Menggunakan LOLBin (Living-off-the-Land Binary) di autostart." },
  { regex: /\\(?:temp|tmp|appdata\\local\\temp|public|downloads)\\/i, reason: "Program autostart berjalan dari direktori sementara/publik yang rawan disusupi malware." },
  { regex: /\bcmd(?:\.exe)?\s+\/c\b/i, reason: "Menjalankan shell cmd.exe otomatis saat login." },
  { regex: /\.(?:vbs|js|jse|hta|bat|cmd|ps1)\b/i, reason: "Skrip mentah terdaftar langsung di autostart Windows." },
];

const SUSPICIOUS_OUTBOUND_PORTS = new Map<number, string>([
  [4444, "Port umum reverse shell / Metasploit (4444)"],
  [1337, "Port tidak standar yang sering dipakai C2/backdoor (1337)"],
  [6667, "Port IRC (sering digunakan botnet klasik)"],
  [9001, "Port Tor / relay tidak standar (9001)"],
  [9050, "Port proxy Tor SOCKS (9050)"],
  [31337, "Port historis backdoor/trojan (31337)"],
]);

const KNOWN_OUTBOUND_SERVICE_HINTS = new Map<number, string>([
  [80, "HTTP"],
  [443, "HTTPS / TLS"],
  [22, "SSH"],
  [53, "DNS"],
  [123, "NTP"],
  [445, "SMB"],
  [3389, "RDP"],
  [5222, "XMPP / Chat"],
  [5432, "PostgreSQL"],
  [3306, "MySQL"],
  [8080, "HTTP Proxy / Alt"],
  [8443, "HTTPS Alt"],
]);

function parseHostForensicsTriage(
  snapshot: string,
  hostname: string,
): HostForensicsTriage {
  const startupEntries: ForensicStartupEntry[] = [];
  const startupRegex = /^ForensicStartup:\s*(.+)$/gim;
  let match: RegExpExecArray | null;
  while ((match = startupRegex.exec(snapshot)) !== null) {
    const rawLine = match[1];
    if (!rawLine) continue;
    const parts = rawLine.split("|");
    if (parts.length < 3) continue;
    const location = (parts[0] ?? "").trim();
    const name = (parts[1] ?? "").trim();
    const command = parts.slice(2).join("|").trim();
    const hit = SUSPICIOUS_STARTUP_RULES.find((r) => r.regex.test(command));
    startupEntries.push({
      location,
      name,
      command,
      suspicious: Boolean(hit),
      reason: hit?.reason ?? null,
    });
  }

  const adminsRaw = snapshot.match(/^ForensicLocalAdmins\s*=\s*(.+)$/im)?.[1]?.trim() ?? "";
  const localAdmins =
    adminsRaw && !/^unknown$/i.test(adminsRaw) && !/^none$/i.test(adminsRaw)
      ? adminsRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const establishedRaw =
    snapshot.match(/^ForensicEstablishedTcp\s*=\s*(.+)$/im)?.[1]?.trim() ?? "";
  const establishedConnections: ForensicEstablishedConnection[] = [];
  if (establishedRaw && !/^none$/i.test(establishedRaw)) {
    for (const token of establishedRaw.split(",")) {
      const cleaned = token.trim();
      if (!cleaned) continue;
      const lastColon = cleaned.lastIndexOf(":");
      if (lastColon <= 0) continue;
      const remoteAddress = cleaned.slice(0, lastColon).trim();
      const remotePort = Number.parseInt(cleaned.slice(lastColon + 1).trim(), 10);
      if (!Number.isFinite(remotePort) || remotePort <= 0) continue;
      const suspiciousReason = SUSPICIOUS_OUTBOUND_PORTS.get(remotePort) ?? null;
      establishedConnections.push({
        remoteAddress,
        remotePort,
        serviceHint: KNOWN_OUTBOUND_SERVICE_HINTS.get(remotePort) ?? `TCP/${remotePort}`,
        suspicious: Boolean(suspiciousReason),
        reason: suspiciousReason,
      });
    }
  }

  const eventsRaw = snapshot.match(/^ForensicSecurityEvents\s*=\s*(.+)$/im)?.[1]?.trim() ?? "";
  const securityEvents: ForensicSecurityEventSummary = {
    status: "unavailable",
    failedLogins24h: 0,
    newAccounts24h: 0,
    logCleared24h: 0,
  };
  if (eventsRaw) {
    const failed = Number.parseInt(eventsRaw.match(/FailedLogins:(\d+)/i)?.[1] ?? "0", 10);
    const created = Number.parseInt(eventsRaw.match(/NewAccounts:(\d+)/i)?.[1] ?? "0", 10);
    const cleared = Number.parseInt(eventsRaw.match(/LogCleared:(\d+)/i)?.[1] ?? "0", 10);
    const statusStr = eventsRaw.match(/Status:([A-Za-z_]+)/i)?.[1]?.toLowerCase() ?? "";
    securityEvents.failedLogins24h = Number.isFinite(failed) ? failed : 0;
    securityEvents.newAccounts24h = Number.isFinite(created) ? created : 0;
    securityEvents.logCleared24h = Number.isFinite(cleared) ? cleared : 0;
    securityEvents.status =
      statusStr === "ok"
        ? "ok"
        : statusStr === "admin_required"
          ? "admin_required"
          : "unavailable";
  }

  const collectedAtUtc =
    snapshot.match(/^#\s*CollectedAt:\s*(.+)$/im)?.[1]?.trim() ?? new Date().toISOString();
  const explicitSha = snapshot.match(/^ForensicSnapshotSha256\s*=\s*([a-fA-F0-9]{64})$/im)?.[1];
  const snapshotSha256 =
    explicitSha?.toLowerCase() ??
    crypto.createHash("sha256").update(snapshot, "utf8").digest("hex");

  const collected =
    startupEntries.length > 0 ||
    localAdmins.length > 0 ||
    establishedConnections.length > 0 ||
    securityEvents.status !== "unavailable" ||
    Boolean(explicitSha);

  let suspiciousCount =
    startupEntries.filter((e) => e.suspicious).length +
    establishedConnections.filter((c) => c.suspicious).length;
  if (securityEvents.logCleared24h > 0) suspiciousCount += 1;
  if (securityEvents.failedLogins24h >= 10) suspiciousCount += 1;
  if (securityEvents.newAccounts24h > 0) suspiciousCount += 1;

  const safeHostTag = hostname.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase() || "HOST";

  return {
    collected,
    evidenceId: `EVD-${safeHostTag}-${snapshotSha256.slice(0, 10).toUpperCase()}`,
    snapshotSha256,
    collectedAtUtc,
    suspiciousCount,
    startupEntries,
    localAdmins,
    establishedConnections,
    securityEvents,
  };
}

  const exposedPorts = parseExposedTcpPorts(input.configSnapshot);
  const hostForensics = parseHostForensicsTriage(input.configSnapshot, input.hostname);
  if (hostForensics.collected) {
    sourcesUsed.push("guardians_dfir_host_triage");
  }

  return {
    osFamily: input.osFamily,
    assetProfile: input.assetProfile,
    hostname: input.hostname,
    osVersion: input.osVersion,
    complianceScore,
    riskLevel,
    passedCount,
    failedCount,
    warnCount,
    controls,
    cveFindings: osvResult.hits,
    exposedPorts,
    hostForensics,
    executiveBrief,
    remediationScript,
    sourcesUsed,
    requiresHitlForRemediation: true,
  };
}
