/**
 * Everything the AI Assistant may search or open. The model can only refer to these IDs; links are
 * built from this list on the server, never from model output.
 */
export interface AssistantPage { id: string; title: string; href: string; description: string; keywords: string[];
  /** What Nara says for it, in Indonesian; the title when absent. */
  spoken?: string }
export interface AssistantField { name: string; label: string; kind: "domain_ip_url" | "url" | "username" | "email" | "phone" | "sha256" | "hostname" }
export interface AssistantFeature { id: string; title: string; href: string; description: string; keywords: string[]; fields: AssistantField[]; extraQuery?: Record<string, string>;
  /** What Nara says for it, in Indonesian (short; reads well after "Satu," and after "Saya buka"). */
  spoken: string }

export const ASSISTANT_PAGES: AssistantPage[] = [
  { id: "landing-hero", title: "Beranda: Pertahanan Siber Instansi", href: "/#act-hero", description: "Ringkasan GUARDIAN Lab: pertahanan siber instansi dengan kendali model AI lokal.", keywords: ["beranda", "home", "awal", "tentang", "guardian"] },
  { id: "landing-manifesto", title: "Kedaulatan Data, Tanpa Kompromi", href: "/#act-manifesto", description: "Prinsip kedaulatan data: data sensitif diproses model lokal, cloud hanya untuk IOC publik.", keywords: ["kedaulatan", "data", "privasi", "lokal", "ollama", "manifesto"] },
  { id: "landing-modules", title: "4 Modul Keamanan Utama", href: "/#act-modules", description: "Daftar modul keamanan: OSINT & phishing, malware, web security, OS hardening.", keywords: ["modul", "fitur", "layanan", "daftar"] },
  { id: "landing-command", title: "Masuk ke Ruang Komando", href: "/#act-command", description: "Ajakan masuk ke dashboard SOC.", keywords: ["komando", "mulai", "masuk"] },
  { id: "dashboard", title: "Ringkasan SOC", href: "/dashboard", description: "Dashboard ringkasan pemindaian, log audit, dan status sistem.", keywords: ["dashboard", "ringkasan", "soc", "statistik", "status"] },
  { id: "riwayat", title: "Riwayat Scan", href: "/dashboard/riwayat", description: "Semua hasil scan dari semua modul, bisa difilter per modul dan severity lalu diunduh sebagai CSV.", keywords: ["riwayat", "histori", "history", "hasil scan", "semua scan"] },
  { id: "kasus", title: "Kasus", href: "/dashboard/kasus", description: "Temuan berbahaya yang dikelompokkan per domain, IP, hash, atau host, lengkap dengan timeline dan status penanganan.", keywords: ["kasus", "temuan", "insiden", "case", "investigasi"] },
  { id: "audit-logs", title: "Log Audit", href: "/dashboard/audit-logs", description: "Jejak aktivitas analis, pemindaian, dan penggunaan model AI.", keywords: ["audit", "log", "jejak", "aktivitas"] },
  { id: "telegram", title: "Telegram Bot", href: "/dashboard/telegram", description: "Menghubungkan akun Telegram ke GuardianLabBot dengan kode login.", keywords: ["telegram", "bot", "chatbot", "hubungkan", "kode login"] },
  { id: "mcp-access", title: "Akses MCP", href: "/dashboard/mcp", description: "Token akses MCP server GUARDIAN untuk klien seperti Claude Code.", keywords: ["mcp", "token", "akses", "klien", "integrasi"] },
  { id: "network-anomaly", title: "Network Anomaly", href: "/dashboard/modules/network-anomaly", spoken: "anomali jaringan", description: "Pemantauan anomali jaringan dari SIEM (Wazuh/OpenSearch).", keywords: ["jaringan", "network", "anomali", "siem", "wazuh"] },
];

export const ASSISTANT_FEATURES: AssistantFeature[] = [
  { id: "osint-identity", spoken: "pencarian akun dan email", title: "OSINT Akun Media Sosial, Email, Nomor Telepon", href: "/dashboard/modules/osint", extraQuery: { mode: "identity" }, description: "Cari akun media sosial dari username, email, dan nomor telepon dalam satu graph, beserta skor verifikasi.", keywords: ["osint", "username", "akun", "media sosial", "sosmed", "email", "nomor", "telepon", "hp", "identitas", "bot"],
    fields: [{ name: "username", label: "Username", kind: "username" }, { name: "email", label: "Email", kind: "email" }, { name: "phone", label: "Nomor telepon", kind: "phone" }] },
  { id: "phishing", spoken: "pemeriksaan phishing", title: "Phishing & Email", href: "/dashboard/modules/phishing", description: "Analisis URL mencurigakan dan header email (pengirim, reply-to) untuk phishing.", keywords: ["phishing", "email", "tautan", "link", "penipuan", "spoofing"],
    fields: [{ name: "url", label: "URL mencurigakan", kind: "url" }, { name: "from", label: "Alamat pengirim", kind: "email" }, { name: "replyTo", label: "Alamat reply-to", kind: "email" }] },
  { id: "malware-scan", spoken: "pemeriksaan malware", title: "Malware & File Scan", href: "/dashboard/modules/malware-scan", description: "Periksa file atau hash SHA-256 ke VirusTotal/MalwareBazaar dan forensik statis.", keywords: ["malware", "file", "berkas", "hash", "sha256", "virus", "lampiran"],
    fields: [{ name: "sha256", label: "Hash SHA-256", kind: "sha256" }] },
  { id: "web-security", spoken: "pemeriksaan keamanan situs", title: "Web Security Scan", href: "/dashboard/modules/web-security", description: "Pemeriksaan pasif header keamanan dan TLS situs web.", keywords: ["web", "situs", "website", "header", "tls", "ssl", "keamanan web"],
    fields: [{ name: "url", label: "URL situs", kind: "url" }] },
  { id: "data-breach", spoken: "pencarian kebocoran data", title: "Data Breach: Kebocoran Data Domain", href: "/dashboard/modules/data-breach", description: "Cari data bocor (akun, kata sandi, data pribadi) untuk domain instansi dan buat laporan PDF tindakan.", keywords: ["kebocoran", "bocor", "data bocor", "breach", "leak", "kredensial", "kata sandi bocor", "data pribadi"],
    fields: [{ name: "domain", label: "Domain instansi", kind: "domain_ip_url" }] },
  { id: "os-hardening", spoken: "audit keamanan server", title: "OS Hardening Audit", href: "/dashboard/modules/os-hardening", description: "Audit konfigurasi server terhadap benchmark CIS dan CVE paket.", keywords: ["hardening", "server", "cis", "konfigurasi", "os", "linux", "windows"],
    fields: [{ name: "hostname", label: "Hostname", kind: "hostname" }] },
];

/** The name Nara says for a page or feature. */
export const spokenName = (target: { title: string; spoken?: string }): string => target.spoken ?? target.title;

/** Query parameter names each workspace reads to pre-fill its form. */
export const PREFILL_FLAG = "assistant";

/** Button labels the assistant never exposes or presses (approve/reject decisions, deletes, logout, revocations, payments). */
export const CONTROL_DENY_LABEL = /\b(setuju|setujui|approve|tolak|reject|konfirmasi|hapus|delete|remove|logout|log out|sign out|keluar|putuskan|cabut|revoke|nonaktif\w*|disable|reset|bayar|pay|transfer|kata sandi|password)\b/i;
