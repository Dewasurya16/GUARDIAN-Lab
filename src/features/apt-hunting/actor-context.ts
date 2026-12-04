import type { AptMatch } from "./types";

export const actorContexts: Record<string, AptMatch["context"]> = {
  "earth-estries": {
    description: "Workbook mengaitkan indikator dengan Earth Estries dan mencantumkan Salt Typhoon pada label sumber. Hubungan nama perlu diperiksa pada laporan asli.",
    references: [{ title: "Trend Micro: Earth Estries", url: "https://www.trendaisecurity.com/es-es/resources-insights/trendai-security-blog/earth-estries" }], techniques: [],
  },
  "amaranth-dragon": {
    description: "Check Point melaporkan hubungan Amaranth-Dragon dengan ekosistem APT41. Hubungan ini tidak menyamakan kedua kelompok secara otomatis.",
    references: [{ title: "Check Point: laporan Amaranth-Dragon", url: "https://research.checkpoint.com/2026/9th-february-threat-intelligence-report/" }], techniques: [],
  },
  "tgr-sta-1030": {
    description: "Unit 42 melacak klaster sementara TGR-STA-1030, juga dikenal sebagai UNC6619. Penetapan organisasi pelaku masih memerlukan bukti lanjutan.",
    references: [{ title: "Unit 42: Shadow Campaigns", url: "https://unit42.paloaltonetworks.com/shadow-campaigns-uncovering-global-espionage/" }], techniques: [],
  },
  "earth-lamia": {
    description: "Earth Lamia merupakan label kelompok pada workbook. Asosiasi indikator lokal ini harus diperiksa terhadap laporan serta periode observasinya.",
    references: [{ title: "CERT-PH: Earth Lamia", url: "https://www.ncert.gov.ph/2025/06/02/earth-lamia-targets-organizations-in-brazil-india-and-southeast-asia/" }], techniques: [],
  },
  sidewinder: {
    description: "Konteks kelompok Sidewinder dari MITRE ATT&CK G0121. Teknik berikut adalah sebagian referensi kelompok, bukan teknik yang teramati pada target ini.",
    attackGroupId: "G0121", attackModified: "2026-07-31", attackSnapshot: "2026-12-03 (subset terkurasi)",
    references: [{ title: "MITRE ATT&CK: Sidewinder", url: "https://attack.mitre.org/groups/G0121/" }],
    techniques: [
      { id: "T1071.001", name: "Web Protocols", url: "https://attack.mitre.org/techniques/T1071/001/" },
      { id: "T1119", name: "Automated Collection", url: "https://attack.mitre.org/techniques/T1119/" },
      { id: "T1020", name: "Automated Exfiltration", url: "https://attack.mitre.org/techniques/T1020/" },
    ],
  },
};
