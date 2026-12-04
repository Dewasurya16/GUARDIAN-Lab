export const telegramFeatures = [
  {id:"overview",label:"Ringkasan SOC",path:"/dashboard",group:"soc"},
  {id:"incidents",label:"Insiden Keamanan",path:"/dashboard/incidents",group:"soc"},
  {id:"approvals",label:"Persetujuan HITL",path:"/dashboard/approvals",group:"soc"},
  {id:"audit",label:"Log Audit",path:"/dashboard/audit-logs",group:"soc"},
  {id:"osint",label:"OSINT Domain, IP, URL",path:"/dashboard/modules/osint",group:"osint"},
  {id:"osint_identity",label:"OSINT Akun Media Sosial, Email, Nomor Telepon",path:"/dashboard/modules/osint",group:"osint"},
  {id:"phishing",label:"Phishing & Email",path:"/dashboard/modules/phishing",group:null},
  {id:"malware",label:"Malware & File Scan",path:"/dashboard/modules/malware-scan",group:null},
  {id:"web",label:"Web Security Scan",path:"/dashboard/modules/web-security",group:null},
  {id:"hardening",label:"OS Hardening Audit",path:"/dashboard/modules/os-hardening",group:null},
] as const;
export type FeatureId=typeof telegramFeatures[number]["id"];
/** Main-menu entries that open a submenu instead of a single feature. */
export const featureGroups={
  soc:{label:"Pusat Komando SOC",prompt:"Pusat Komando SOC (hanya baca). Pilih menu:"},
  osint:{label:"Threat OSINT & Graph",prompt:"Pilih jenis OSINT:"},
} as const;
/** SOC workspace reads: they run as soon as the button is pressed, without asking for input. */
export const instantFeatures=["overview","incidents","approvals","audit"] as const satisfies readonly FeatureId[];
export type InstantFeatureId=typeof instantFeatures[number];
export const isInstant=(id:FeatureId):id is InstantFeatureId=>(instantFeatures as readonly string[]).includes(id);
/** An incident code such as INC-2026-001 anywhere in a message. */
export const incidentCode=/\b[A-Z]{2,5}-\d{4}-\d{1,6}\b/i;

export function appOrigin():string {
  const url=new URL(process.env.TELEGRAM_APP_URL||"");
  if(url.protocol!=="https:"||url.username||url.password||url.pathname!=="/"||url.search||url.hash||["localhost","127.0.0.1","[::1]"].includes(url.hostname))throw new Error("Configure public HTTPS TELEGRAM_APP_URL");
  return url.origin;
}

export const featurePrompts:Record<Exclude<FeatureId,InstantFeatureId>,string>={
  osint:"Kirim domain, IP, atau URL, misalnya example.com, 8.8.8.8, atau https://example.com/login.",
  osint_identity:["Kirim username saja, atau gabungkan dengan email dan/atau nomor telepon (maks. satu dari tiap jenis).",
    "Pisahkan dengan koma atau baris baru. Contoh:","johndoe","johndoe, john@mail.com","johndoe, john@mail.com, +6281234567890","",
    "Semua input digabung dalam satu graph. Analisis berjalan di latar belakang hingga ±3 menit; hasil dan file graph dikirim otomatis."].join("\n"),
  phishing:"Kirim URL atau domain yang ingin diperiksa phishing.",
  malware:"Kirim SHA-256 tepat 64 karakter dari file yang ingin diperiksa.",
  web:"Kirim URL lengkap, misalnya https://example.com.",
  hardening:"Tempelkan snapshot konfigurasi OS minimal 10 karakter.",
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
