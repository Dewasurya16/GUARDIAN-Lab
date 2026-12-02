import type { IncidentSeverity } from "@/lib/schemas/security";

export type HardeningBenchmarkProfile =
  | "cis_linux"
  | "ssh_firewall"
  | "web_server";

export type HardeningExecutionMode = "audit_only" | "generate_remediation";

export type HardeningProfileLevel = "level_1" | "level_2";

export type HardeningControlDomain =
  | "ssh_access"
  | "firewall_ports"
  | "kernel_sysctl"
  | "file_permissions"
  | "web_tls";

export interface HardeningJobRequest {
  incidentId?: string;
  targetHost: string;
  benchmarkProfile: HardeningBenchmarkProfile;
  mode: HardeningExecutionMode;
  profileLevel: HardeningProfileLevel;
  controlDomains: HardeningControlDomain[];
  /** Server hardening configs and internal hosts are permanently locked to local Ollama. */
  classification: "internal_sensitive";
}

export interface HardeningControlCheck {
  controlId: string;
  domain: HardeningControlDomain;
  title: string;
  severity: IncidentSeverity;
  baselineExpectation: string;
  dryRunGuidance: string;
}

export interface HardeningControlFinding extends HardeningControlCheck {
  status: "pass" | "fail" | "manual_review";
  observedValue: string;
}

export interface HardeningAssessmentResult {
  targetHost: string;
  benchmarkProfile: HardeningBenchmarkProfile;
  mode: HardeningExecutionMode;
  profileLevel: HardeningProfileLevel;
  complianceScore: number;
  findings: HardeningControlFinding[];
  remediationPreview: string | null;
  evaluatedAt: string;
}

export interface HardeningScannerPort {
  runAssessment(request: HardeningJobRequest): Promise<HardeningAssessmentResult>;
}

export const HARDENING_BENCHMARK_LABELS: Record<
  HardeningBenchmarkProfile,
  { label: string; summary: string; defaultDomains: HardeningControlDomain[] }
> = {
  cis_linux: {
    label: "CIS Linux Benchmark (OS & Kernel)",
    summary:
      "Evaluasi baseline sistem operasi Linux: akses SSH, firewall host, parameter sysctl kernel, dan izin berkas sensitif.",
    defaultDomains: [
      "ssh_access",
      "firewall_ports",
      "kernel_sysctl",
      "file_permissions",
    ],
  },
  ssh_firewall: {
    label: "SSH & Firewall Policy (sshd_config & UFW/nftables)",
    summary:
      "Fokus pada penguncian akses remote SSH, penonaktifan login root/password, dan aturan firewall default-deny.",
    defaultDomains: ["ssh_access", "firewall_ports"],
  },
  web_server: {
    label: "Web Server Hardening (Nginx / Apache & TLS)",
    summary:
      "Audit konfigurasi web server: versi server tersembunyi, TLS 1.2/1.3 modern, header keamanan, dan port terpapar.",
    defaultDomains: ["web_tls", "firewall_ports", "file_permissions"],
  },
};

export const HARDENING_DOMAIN_LABELS: Record<
  HardeningControlDomain,
  { label: string; shortTag: string }
> = {
  ssh_access: { label: "SSH & Akses Root", shortTag: "SSH" },
  firewall_ports: { label: "Firewall & Port Terbuka", shortTag: "FW" },
  kernel_sysctl: { label: "Kernel & Sysctl", shortTag: "SYSCTL" },
  file_permissions: { label: "Izin Berkas & Auditd", shortTag: "PERM" },
  web_tls: { label: "Nginx/Apache & TLS", shortTag: "TLS" },
};

export const HARDENING_BASELINE_CONTROLS: Record<
  HardeningControlDomain,
  HardeningControlCheck[]
> = {
  ssh_access: [
    {
      controlId: "CIS-5.2.8",
      domain: "ssh_access",
      title: "Nonaktifkan PermitRootLogin & PasswordAuthentication pada SSH",
      severity: "critical",
      baselineExpectation: "PermitRootLogin no, PasswordAuthentication no, PubkeyAuthentication yes",
      dryRunGuidance:
        "Tambahkan drop-in /etc/ssh/sshd_config.d/99-hardening.conf lalu validasi dengan sshd -t sebelum reload.",
    },
    {
      controlId: "CIS-5.2.13",
      domain: "ssh_access",
      title: "Batasi MaxAuthTries dan Idle Timeout sesi SSH",
      severity: "high",
      baselineExpectation: "MaxAuthTries <= 4, ClientAliveInterval 300, ClientAliveCountMax 2",
      dryRunGuidance:
        "Tetapkan batas percobaan autentikasi dan timeout sesi idle untuk menekan brute-force.",
    },
  ],
  firewall_ports: [
    {
      controlId: "CIS-3.5.1",
      domain: "firewall_ports",
      title: "Aktifkan kebijakan firewall default-deny pada traffic masuk",
      severity: "critical",
      baselineExpectation: "UFW / nftables aktif dengan default incoming deny dan whitelist port layanan wajib",
      dryRunGuidance:
        "Pastikan aturan allow SSH manajemen aktif sebelum menerapkan default deny incoming.",
    },
    {
      controlId: "CIS-2.2.1",
      domain: "firewall_ports",
      title: "Nonaktifkan layanan jaringan & port tidak diperlukan",
      severity: "medium",
      baselineExpectation: "Hanya port layanan terotorisasi yang berstatus LISTEN pada interface publik/internal",
      dryRunGuidance:
        "Audit socket listening melalui ss -tulnp dan nonaktifkan service daemon yang tidak terpakai.",
    },
  ],
  kernel_sysctl: [
    {
      controlId: "CIS-3.3.1",
      domain: "kernel_sysctl",
      title: "Aktifkan proteksi network stack kernel (SYN cookies & RP filter)",
      severity: "high",
      baselineExpectation: "net.ipv4.tcp_syncookies=1, net.ipv4.conf.all.rp_filter=1, net.ipv4.ip_forward=0",
      dryRunGuidance:
        "Simpan parameter pada /etc/sysctl.d/99-hardening.conf dan tinjau dengan sysctl --system (dry-run).",
    },
    {
      controlId: "CIS-1.5.1",
      domain: "kernel_sysctl",
      title: "Aktifkan ASLR penuh dan batasi core dump",
      severity: "medium",
      baselineExpectation: "kernel.randomize_va_space=2, fs.suid_dumpable=0",
      dryRunGuidance:
        "Verifikasi randomize_va_space dan limits.conf untuk mencegah kebocoran memori proses.",
    },
  ],
  file_permissions: [
    {
      controlId: "CIS-6.1.2",
      domain: "file_permissions",
      title: "Kunci izin berkas kredensial sistem (/etc/shadow, /etc/passwd)",
      severity: "high",
      baselineExpectation: "/etc/passwd 0644 root:root, /etc/shadow 0640 atau 0000 root:shadow",
      dryRunGuidance:
        "Periksa kepemilikan dan mode chmod berkas sistem serta pastikan auditd mencatat perubahan.",
    },
  ],
  web_tls: [
    {
      controlId: "WEB-TLS-01",
      domain: "web_tls",
      title: "Sembunyikan banner versi server dan wajibkan TLS 1.2/1.3",
      severity: "high",
      baselineExpectation: "server_tokens off (Nginx) / ServerTokens Prod (Apache), ssl_protocols TLSv1.2 TLSv1.3",
      dryRunGuidance:
        "Terapkan header HSTS, X-Content-Type-Options: nosniff, dan uji konfigurasi dengan nginx -t.",
    },
    {
      controlId: "WEB-HDR-02",
      domain: "web_tls",
      title: "Batasi metode HTTP dan aktifkan rate limiting endpoint sensitif",
      severity: "medium",
      baselineExpectation: "Nonaktifkan TRACE/TRACK, aktifkan limit_req_zone pada endpoint login/API",
      dryRunGuidance:
        "Tambahkan blok limit_req pada virtual host dan verifikasi tanpa memutus trafik produksi.",
    },
  ],
};
