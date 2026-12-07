/**
 * Bot menu = the landing page: the SOC command room, then the eight modules in landing-page order.
 * `about` tells the AI router what each entry does (and what it accepts).
 */
export const telegramFeatures = [
  {id:"overview",label:"Ringkasan SOC",path:"/dashboard",group:"soc",about:"metrik SOC 7 hari terakhir"},
  {id:"briefing",label:"Ringkasan Keamanan AI (7 hari)",path:"/dashboard",group:"soc",about:"ringkasan keamanan buatan AI"},
  {id:"audit",label:"Log Audit",path:"/dashboard/audit-logs",group:"soc",about:"log audit terbaru (Admin SOC)"},
  {id:"osint_identity",label:"OSINT Identitas",path:"/dashboard/modules/osint",group:null,about:"jejak akun dari username, email, nomor telepon; estimasi lokasi"},
  {id:"phishing",label:"Phising & Email Detector",path:"/dashboard/modules/phishing",group:null,about:"URL, domain, IP, alamat email, atau email mentah/.eml yang dicurigai phishing"},
  {id:"qr",label:"QR Phising & QRIS",path:"/dashboard/qr-phising",group:null,about:"foto QR, tautan dari QR, atau payload QRIS"},
  {id:"malware",label:"Malware & File Scan",path:"/dashboard/modules/malware-scan",group:null,about:"hash SHA-256 file"},
  {id:"web",label:"Web Security Scan",path:"/dashboard/modules/web-security",group:null,about:"header keamanan, TLS, CAA situs"},
  {id:"hardening",label:"OS Hardening Audit",path:"/dashboard/modules/os-hardening",group:null,about:"konfigurasi Linux/Windows terhadap CIS"},
  {id:"breach",label:"Data Breach",path:"/dashboard/modules/data-breach",group:null,about:"kebocoran akun dan infostealer per domain instansi"},
  {id:"ss7",label:"SS7 Security Scan (segera hadir)",path:"/",group:null,about:"belum tersedia"},
] as const;
export type FeatureId=typeof telegramFeatures[number]["id"];
/** Main-menu entries that open a submenu instead of a single feature. */
export const featureGroups={
  soc:{label:"Ruang Komando SOC",prompt:"Ruang Komando SOC (hanya baca). Pilih menu:"},
} as const;
/** SOC workspace reads: they run as soon as the button is pressed, without asking for input. */
export const instantFeatures=["overview","briefing","audit"] as const satisfies readonly FeatureId[];
export type InstantFeatureId=typeof instantFeatures[number];
export const isInstant=(id:FeatureId):id is InstantFeatureId=>(instantFeatures as readonly string[]).includes(id);
/** On the landing page but not built yet: the button explains that instead of asking for input. */
export const comingSoonFeatures=["ss7"] as const satisfies readonly FeatureId[];
export const isComingSoon=(id:FeatureId)=>(comingSoonFeatures as readonly string[]).includes(id);
/** Features whose input may be long (pasted email or configuration) or a file. */
export const longInputFeatures=["phishing","hardening","qr"] as const satisfies readonly FeatureId[];
export const acceptsLongInput=(id:string)=>(longInputFeatures as readonly string[]).includes(id);

export function appOrigin():string {
  const url=new URL(process.env.TELEGRAM_APP_URL||"");
  if(url.protocol!=="https:"||url.username||url.password||url.pathname!=="/"||url.search||url.hash||["localhost","127.0.0.1","[::1]"].includes(url.hostname))throw new Error("Configure public HTTPS TELEGRAM_APP_URL");
  return url.origin;
}

export const featurePrompts:Record<Exclude<FeatureId,InstantFeatureId>,string>={
  osint_identity:["Kirim username saja, atau gabungkan dengan email dan/atau nomor telepon (maks. satu dari tiap jenis), lalu dasar pencarian di baris Kasus: dan Tujuan:.",
    "Contoh:","johndoe, john@mail.com, +6281234567890","Kasus: SPRIN/012/XII/2026","Tujuan: verifikasi akun yang dilaporkan dalam aduan penipuan","",
    "Nomor kasus atau surat tugas (3–100 karakter) dan tujuan (10–300 karakter) wajib diisi dan dicatat di log audit.",
    "Semua input digabung dalam satu graph. Analisis berjalan di latar belakang hingga ±3 menit; hasil dan file graph dikirim otomatis."].join("\n"),
  phishing:["Kirim salah satu:","• URL, domain, IP, atau alamat email pengirim, misalnya https://contoh.com/login",
    "• isi email mentah (header + isi) yang ditempel",
    "• file .eml atau .txt (maks. 100 KB). Email panjang sebaiknya dikirim sebagai file .eml.","",
    "Hasil: skor risiko, typosquatting, umur domain, SPF/DKIM/DMARC, Reply-To/Return-Path, dan pola isi seperti permintaan OTP."].join("\n"),
  qr:["Kirim foto QR (atau gambar QR sebagai file, maks. 5 MB), atau tempel isi QR: tautan atau payload QRIS.","",
    "Tautan diperiksa sampai tujuan akhir (redirect, umur domain, reputasi). QRIS diperiksa merchant, NMID, dan checksum-nya."].join("\n"),
  malware:["Kirim SHA-256 file (64 karakter heksadesimal). Hash dicek ke VirusTotal, MalwareBazaar, dan ThreatFox.","",
    "Cara menghitung hash:","• Windows: certutil -hashfile NAMA_FILE SHA256","• Linux: sha256sum NAMA_FILE","• macOS: shasum -a 256 NAMA_FILE","",
    "Bot tidak menerima file malware. Untuk analisis file, gunakan aplikasi web: file di-hash di browser dan tidak dikirim ke server."].join("\n"),
  web:"Kirim URL lengkap, misalnya https://contoh.go.id. Pemeriksaan pasif: header keamanan, TLS, redirect HTTPS, dan CAA.",
  hardening:["Tempel konfigurasi (misalnya isi sshd_config, sysctl, atau hasil GUARDIANS Scanner), atau kirim file teks (.txt, .conf, .cfg, .inf; maks. 100 KB).",
    "Linux atau Windows dikenali otomatis. Hasil: skor kepatuhan CIS, kontrol gagal beserta perbaikannya, dan CVE."].join("\n"),
  breach:["Kirim domain instansi, misalnya instansi.go.id (bukan akhiran umum seperti go.id). Kirim demo untuk melihat contoh hasil.","",
    "Maksimal tiga pencarian per 10 menit, dihitung bersama aplikasi web. Akun di chat ditampilkan tersamar; daftar lengkap ada di aplikasi web."].join("\n"),
  ss7:"SS7 Security Scan masih dalam pengembangan dan belum dapat dijalankan. Pilih modul lain dari /menu.",
};

/**
 * Without ids: the main menu, where grouped features collapse into one submenu button.
 * With ids: exactly those feature buttons (used after picking a feature or a submenu).
 */
export function featureKeyboard(ids?:readonly FeatureId[]) {
  const rows:{text:string;callback_data:string}[][]=[];
  if(ids)for(const f of telegramFeatures)if(ids.includes(f.id))rows.push([{text:f.label,callback_data:`feature:${f.id}`}]);
  if(!ids)for(const f of telegramFeatures){
    if(!f.group)rows.push([{text:f.label,callback_data:`feature:${f.id}`}]);
    else if(!rows.some(r=>r[0]!.callback_data===`menu:${f.group}`))rows.push([{text:featureGroups[f.group].label,callback_data:`menu:${f.group}`}]);
  }
  return {inline_keyboard:[[{text:"AI Assistant",callback_data:"chat:ai"}],...rows]};
}

export function groupKeyboard(group:keyof typeof featureGroups) {
  return {inline_keyboard:[...telegramFeatures.filter(f=>f.group===group).map(f=>[{text:f.label,callback_data:`feature:${f.id}`}]),[{text:"« Menu utama",callback_data:"menu"}]]};
}
