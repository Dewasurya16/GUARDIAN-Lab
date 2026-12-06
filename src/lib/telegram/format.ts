import { DATA_TYPE_LABEL, SEVERITIES, SEVERITY_LABEL, SOURCE_LABEL, STATUS_LABEL, type BreachReport } from "@/features/data-breach/types";
import type { OsFamily } from "@/features/os-hardening/types";
import { SOURCE_STATUS_TEXT, VERDICT_TEXT } from "@/features/qr-phishing/labels";
import type { QrContent } from "@/features/qr-phishing/parse-qr-content";
import type { QrLinkReport } from "@/features/qr-phishing/types";
import { CHAT_TEXT_LIMIT, clip, defang, joinLines, verdictLabel } from "@/lib/mcp/tools/chat-text";

/** Pure text builders and input detection for the Telegram modules that have no MCP tool (QR, Data Breach). */

export const TELEGRAM_TEXT_LIMIT = CHAT_TEXT_LIMIT;

export function qrLinkText(r: QrLinkReport): string {
  const moved = r.finalUrl !== r.inputUrl;
  const findings = r.findings.slice(0, 5);
  return joinLines([
    "QR Phising & QRIS · tautan",
    `Tautan QR: ${defang(clip(r.inputUrl, 300))}`,
    moved ? `Tujuan akhir: ${defang(clip(r.finalUrl, 300))}` : null,
    `Verdict: ${verdictLabel(r.verdict)} · risiko ${r.riskScore}/100`,
    r.redirects.length > 1 ? `Redirect: ${r.redirects.length} langkah${r.redirects.some(h => h.blocked) ? " (sebagian diblokir pemeriksa)" : ""}` : null,
    `Umur domain: ${r.domainAgeDays === null ? "tidak diketahui" : `${r.domainAgeDays} hari`}${r.registrar ? ` · ${clip(r.registrar, 80)}` : ""}`,
    ...(r.sources.length ? ["", "Sumber reputasi:", ...r.sources.slice(0, 8).map(s => `• ${s.name}: ${SOURCE_STATUS_TEXT[s.status] ?? s.status}`)] : []),
    ...(findings.length ? ["", "Temuan:", ...findings.map(f => `• ${clip(f.title, 120)}: ${clip(f.detail, 200)}`)] : []),
    r.findings.length > findings.length ? `+${r.findings.length - findings.length} temuan lain di aplikasi web.` : null,
    "",
    VERDICT_TEXT[r.verdict]?.advice ?? null,
  ]);
}

const rupiah = (amount: string) => {
  const value = Number(amount);
  return Number.isFinite(value) ? `Rp${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(value)}` : amount;
};

/** QR payloads that are not web links: described locally, nothing is fetched. */
export function qrContentText(content: QrContent): string {
  switch (content.kind) {
    case "url":
      return `QR berisi tautan ${defang(clip(content.url, 300))}.`;
    case "qris":
      return joinLines([
        "QR Phising & QRIS · QRIS",
        `Merchant: ${clip(content.merchantName, 80)}${content.merchantCity ? ` · ${clip(content.merchantCity, 60)}` : ""}`,
        content.nmid ? `NMID: ${clip(content.nmid, 40)}` : "NMID: tidak tercantum",
        `Jenis: ${content.isStatic ? "Statis (nominal diisi pembayar)" : "Dinamis (sekali pakai)"}`,
        content.amount ? `Nominal: ${rupiah(content.amount)}` : null,
        content.providers.length ? `Penyelenggara: ${clip(content.providers.join(", "), 200)}` : null,
        content.checksumValid
          ? "Checksum: valid"
          : "Checksum TIDAK VALID: kode kemungkinan diubah atau ditempel ulang. Jangan bayar sebelum dipastikan ke merchant.",
        "",
        "Cocokkan nama merchant yang muncul di aplikasi pembayaran dengan toko tempat Anda membayar. QRIS tempelan di atas stiker asli adalah modus umum.",
      ]);
    case "wifi":
      return joinLines([`QR berisi jaringan Wi-Fi: ${clip(content.ssid, 80)} (keamanan ${content.security}).`,
        "Sambungkan hanya bila nama jaringan dikenali; Wi-Fi palsu dapat menyadap lalu lintas."]);
    case "message":
      return joinLines([`QR membuat ${content.channel === "sms" ? "SMS" : "email"} ke ${clip(content.recipient, 80)}${content.body ? `: "${clip(content.body, 200)}"` : ""}.`,
        content.channel === "sms" ? "Periksa nomor tujuan; SMS ke nomor premium dapat memotong pulsa." : "Periksa alamat tujuan sebelum mengirim."]);
    case "phone":
      return `QR memanggil nomor ${clip(content.number, 40)}. Pastikan nomor ini milik pihak resmi sebelum menelepon.`;
    case "contact":
      return joinLines(["QR berisi kartu kontak:", content.name ? `Nama: ${clip(content.name, 80)}` : null, content.organization ? `Organisasi: ${clip(content.organization, 80)}` : null,
        content.phones.length ? `Telepon: ${clip(content.phones.join(", "), 120)}` : null, content.emails.length ? `Email: ${clip(content.emails.join(", "), 160)}` : null,
        content.links.length ? `Tautan: ${defang(clip(content.links.join(", "), 200))}` : null]);
    case "location":
      return `QR berisi lokasi ${content.latitude}, ${content.longitude}.`;
    case "app":
      return content.executable
        ? `Berbahaya: QR menjalankan skema ${content.scheme}: yang dapat mengeksekusi kode. Jangan buka.`
        : `QR membuka aplikasi lewat skema ${content.scheme}://. Buka hanya bila Anda mengenali aplikasinya.`;
    case "text":
      return joinLines([`QR berisi teks biasa: "${clip(content.text, 400)}"`, "Tidak ada tautan atau pembayaran yang perlu diperiksa."]);
  }
}

/** Accounts are masked in chat: chat history is kept on Telegram's servers. The web module shows them in full. */
export function maskAccount(account: string): string {
  const at = account.lastIndexOf("@");
  const local = at > 0 ? account.slice(0, at) : account;
  return `${local.slice(0, Math.min(2, local.length))}•••${at > 0 ? account.slice(at) : ""}`;
}

export function breachText(r: BreachReport): string {
  const shown = r.findings.slice(0, 10);
  return joinLines([
    `Data Breach · ${r.domain}${r.demo ? " (data contoh)" : ""}`,
    `Akun terdampak: ${r.findings.length} · ${SEVERITIES.map(s => `${SEVERITY_LABEL[s]} ${r.counts[s] ?? 0}`).join(" · ")}`,
    "Sumber:",
    ...r.sources.map(s => `• ${SOURCE_LABEL[s.id] ?? s.id}: ${STATUS_LABEL[s.status] ?? s.status} (${s.records})`),
    ...(shown.length ? ["", "Akun (disamarkan):", ...shown.map(f => {
      const details = [SEVERITY_LABEL[f.severity], f.dataTypes.filter(t => t !== "email").map(t => DATA_TYPE_LABEL[t]).join(", ") || null,
        f.password ? `kata sandi ${f.password.length} karakter${f.password.sharedWith ? `, sama dengan ${f.password.sharedWith} akun lain` : ""}` : null,
        f.lastSeen ? `terakhir ${f.lastSeen.slice(0, 10)}` : null].filter(Boolean);
      return `• ${maskAccount(f.account)}: ${details.join(" · ")}`;
    })] : []),
    r.findings.length > shown.length ? `+${r.findings.length - shown.length} akun lain di aplikasi web.` : null,
    r.capped ? "Hasil dari sumber dibatasi; daftar lengkap di aplikasi web." : null,
    !r.complete ? "Sebagian data tidak terbaca; hasil belum lengkap." : null,
    ...(r.generalActions.length ? ["", "Tindakan:", ...r.generalActions.slice(0, 5).map(a => `• ${clip(a, 200)}`)] : []),
    "",
    r.conclusion,
  ]);
}

/** A single token is a URL, domain or address; anything with spaces or lines is an email to read. */
export function phishingArgs(input: string): { url: string } | { raw_email: string } {
  const value = input.trim();
  return /\s/.test(value) || value.length > 2048 ? { raw_email: value } : { url: value };
}

const WINDOWS_MARKERS = /\[system access\]|minimumpasswordlength|passwordcomplexity|lockoutbadcount|enablelua|\bhklm\\|secedit|windows defender|get-mppreference|\bwindows\b/i;
const LINUX_MARKERS = /permitrootlogin|passwordauthentication|tcp_syncookies|ufw status|\/etc\/|sysctl|ubuntu|debian|centos|rocky|rhel|\blinux\b/i;

/** Like the web module: GUARDIANS Scanner header lines first, then the content. Defaults to Linux (pasted sshd_config). */
export function detectOsSnapshot(text: string): { osFamily: OsFamily; hostname?: string; osVersion?: string } {
  const hostname = /^\s*Hostname\s*[:=]\s*([^\r\n]+)/im.exec(text)?.[1]?.trim().slice(0, 255);
  const osVersion = /^\s*OSVersion\s*[:=]\s*([^\r\n]+)/im.exec(text)?.[1]?.trim().slice(0, 128);
  const osFamily: OsFamily = osVersion && /windows/i.test(osVersion) ? "windows"
    : osVersion && LINUX_MARKERS.test(osVersion) ? "linux"
    : LINUX_MARKERS.test(text) ? "linux" : WINDOWS_MARKERS.test(text) ? "windows" : "linux";
  return { osFamily, ...(hostname ? { hostname } : {}), ...(osVersion ? { osVersion } : {}) };
}
