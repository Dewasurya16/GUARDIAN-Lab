export interface PeSectionInfo {
  name: string;
  virtualSize: number;
  rawSize: number;
  entropy: number;
  suspicious: boolean;
}

export interface SuspiciousApiImport {
  api: string;
  category: string;
}

export interface PeForensicsSummary {
  isPe: boolean;
  architecture: string;
  subsystem: string;
  compileTimestampUtc: string | null;
  timestompSuspicious: boolean;
  sectionCount: number;
  sections: PeSectionInfo[];
  suspiciousImports: SuspiciousApiImport[];
}

export interface DocumentMetadataField {
  label: string;
  value: string;
}

export interface DocumentMetadataForensics {
  format: string;
  fields: DocumentMetadataField[];
  activeContentFlags: string[];
}

export interface ForensicStringsSummary {
  totalArtifacts: number;
  registryKeys: string[];
  filePaths: string[];
  commands: string[];
  emails: string[];
  base64Blobs: string[];
}

export interface ForensicChainOfCustody {
  evidenceId: string;
  acquiredAtUtc: string;
  sha256: string;
  sha1: string | null;
  md5: string | null;
  acquisitionMethod: "binary_upload" | "hash_lookup";
}

const SUSPICIOUS_WIN32_APIS: Array<{ api: string; category: string }> = [
  { api: "VirtualAllocEx", category: "Process Injection" },
  { api: "WriteProcessMemory", category: "Process Injection" },
  { api: "CreateRemoteThread", category: "Process Injection" },
  { api: "NtUnmapViewOfSection", category: "Process Hollowing" },
  { api: "SetWindowsHookEx", category: "Keylogging / Hooking" },
  { api: "GetAsyncKeyState", category: "Keylogging / Hooking" },
  { api: "IsDebuggerPresent", category: "Anti-Debug / Evasion" },
  { api: "CheckRemoteDebuggerPresent", category: "Anti-Debug / Evasion" },
  { api: "CryptEncrypt", category: "Crypto / Ransomware" },
  { api: "URLDownloadToFile", category: "Downloader / Network" },
  { api: "InternetOpenUrl", category: "Downloader / Network" },
  { api: "WinExec", category: "Command Execution" },
  { api: "ShellExecute", category: "Command Execution" },
  { api: "RegSetValueEx", category: "Registry Persistence" },
  { api: "AdjustTokenPrivileges", category: "Privilege Escalation" },
  { api: "OpenProcess", category: "Process Access" },
];

const PACKER_SECTION_REGEX = /^(upx|aspack|\.vmp|\.themida|\.enigma|\.petite|\.mpress)/i;

function computeBufferEntropy(slice: Buffer): number {
  if (slice.length === 0) return 0;
  const freq = new Uint32Array(256);
  for (let i = 0; i < slice.length; i += 1) {
    const byteVal = slice[i];
    if (byteVal !== undefined) {
      freq[byteVal] = (freq[byteVal] ?? 0) + 1;
    }
  }
  let entropy = 0;
  const len = slice.length;
  for (let i = 0; i < 256; i += 1) {
    const count = freq[i] ?? 0;
    if (count === 0) continue;
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return Number(entropy.toFixed(2));
}

function decodePeMachine(machine: number): string {
  switch (machine) {
    case 0x014c:
      return "x86 (32-bit)";
    case 0x8664:
      return "x64 (64-bit)";
    case 0xaa64:
      return "ARM64";
    case 0x01c4:
      return "ARM Thumb-2";
    default:
      return `0x${machine.toString(16).toUpperCase()}`;
  }
}

function decodePeSubsystem(subsystem: number): string {
  switch (subsystem) {
    case 1:
      return "Native / Kernel Driver";
    case 2:
      return "Windows GUI";
    case 3:
      return "Windows Console (CUI)";
    case 10:
      return "EFI Application";
    default:
      return `Subsystem #${subsystem}`;
  }
}

export function parsePeForensics(
  buffer: Buffer,
  inspectText: string,
): PeForensicsSummary | null {
  if (buffer.length < 0x40 || buffer[0] !== 0x4d || buffer[1] !== 0x5a) {
    return null;
  }

  const peOffset = buffer.readUInt32LE(0x3c);
  if (peOffset < 0x40 || peOffset + 24 > buffer.length) {
    return null;
  }

  if (
    buffer[peOffset] !== 0x50 ||
    buffer[peOffset + 1] !== 0x45 ||
    buffer[peOffset + 2] !== 0x00 ||
    buffer[peOffset + 3] !== 0x00
  ) {
    return null;
  }

  const coffStart = peOffset + 4;
  const machine = buffer.readUInt16LE(coffStart);
  const sectionCount = buffer.readUInt16LE(coffStart + 2);
  const timeDateStamp = buffer.readUInt32LE(coffStart + 4);
  const sizeOfOptionalHeader = buffer.readUInt16LE(coffStart + 16);

  let compileTimestampUtc: string | null = null;
  let timestompSuspicious = false;
  if (timeDateStamp > 0) {
    const dt = new Date(timeDateStamp * 1000);
    if (!Number.isNaN(dt.getTime())) {
      compileTimestampUtc = dt.toISOString();
      const year = dt.getUTCFullYear();
      const maxValidYear = new Date().getUTCFullYear() + 1;
      timestompSuspicious = year < 1998 || year > maxValidYear;
    }
  } else {
    timestompSuspicious = true;
  }

  const optStart = coffStart + 20;
  let subsystem = "Tidak diketahui";
  if (sizeOfOptionalHeader >= 70 && optStart + 70 <= buffer.length) {
    const subsystemVal = buffer.readUInt16LE(optStart + 68);
    subsystem = decodePeSubsystem(subsystemVal);
  }

  const sectionTableStart = optStart + sizeOfOptionalHeader;
  const sections: PeSectionInfo[] = [];
  const maxSections = Math.min(sectionCount, 24);
  for (let i = 0; i < maxSections; i += 1) {
    const entryOffset = sectionTableStart + i * 40;
    if (entryOffset + 40 > buffer.length) break;

    const rawName = buffer
      .subarray(entryOffset, entryOffset + 8)
      .toString("ascii")
      .replace(/\0+$/g, "")
      .trim();
    const name = rawName || `sec_${i}`;
    const virtualSize = buffer.readUInt32LE(entryOffset + 8);
    const rawSize = buffer.readUInt32LE(entryOffset + 16);
    const rawPtr = buffer.readUInt32LE(entryOffset + 20);

    let entropy = 0;
    if (rawSize > 0 && rawPtr < buffer.length) {
      const end = Math.min(buffer.length, rawPtr + Math.min(rawSize, 512 * 1024));
      entropy = computeBufferEntropy(buffer.subarray(rawPtr, end));
    }

    const suspicious =
      entropy >= 7.2 ||
      PACKER_SECTION_REGEX.test(name) ||
      (rawSize === 0 && virtualSize > 4096);

    sections.push({ name, virtualSize, rawSize, entropy, suspicious });
  }

  const suspiciousImports: SuspiciousApiImport[] = [];
  for (const item of SUSPICIOUS_WIN32_APIS) {
    if (inspectText.includes(item.api)) {
      suspiciousImports.push(item);
    }
  }

  return {
    isPe: true,
    architecture: decodePeMachine(machine),
    subsystem,
    compileTimestampUtc,
    timestompSuspicious,
    sectionCount,
    sections,
    suspiciousImports,
  };
}

function cleanPdfValue(raw: string): string {
  return raw
    .replace(/\\([()\\])/g, "$1")
    .replace(/[\r\n\0]+/g, " ")
    .trim()
    .slice(0, 120);
}

function formatPdfDate(raw: string): string {
  const m = raw.match(/D:(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/);
  if (!m) return cleanPdfValue(raw);
  return `${m[1]}-${m[2]}-${m[3]} ${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}`;
}

export function extractDocumentMetadataForensics(
  buffer: Buffer,
  inspectText: string,
  zipEntries: string[] | null,
): DocumentMetadataForensics | null {
  // 1. PDF Metadata & Active Content Forensics
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    const fields: DocumentMetadataField[] = [];
    const pdfVersion = inspectText.match(/%PDF-(\d+\.\d+)/)?.[1];
    if (pdfVersion) {
      fields.push({ label: "Versi PDF", value: `PDF ${pdfVersion}` });
    }

    const tags: Array<{ key: string; label: string; isDate?: boolean }> = [
      { key: "Author", label: "Penulis (Author)" },
      { key: "Creator", label: "Aplikasi Pembuat (Creator)" },
      { key: "Producer", label: "PDF Producer" },
      { key: "Title", label: "Judul Dokumen" },
      { key: "CreationDate", label: "Tanggal Dibuat", isDate: true },
      { key: "ModDate", label: "Tanggal Dimodifikasi", isDate: true },
    ];

    for (const tag of tags) {
      const re = new RegExp(`/${tag.key}\\s*\\(([^)]{1,140})\\)`);
      const match = inspectText.match(re);
      if (match?.[1]) {
        const val = tag.isDate ? formatPdfDate(match[1]) : cleanPdfValue(match[1]);
        if (val) fields.push({ label: tag.label, value: val });
      }
    }

    const activeContentFlags: string[] = [];
    if (/\/JavaScript\b|\/JS\b/.test(inspectText)) {
      activeContentFlags.push("PDF memuat skrip /JavaScript tersemat");
    }
    if (/\/OpenAction\b|\/AA\b/.test(inspectText)) {
      activeContentFlags.push("PDF memiliki pemicu otomatis /OpenAction atau /AA");
    }
    if (/\/Launch\b/.test(inspectText)) {
      activeContentFlags.push("PDF mencoba menjalankan perintah eksternal (/Launch)");
    }
    if (/\/EmbeddedFile\b/.test(inspectText)) {
      activeContentFlags.push("PDF menyertakan berkas terlampir (/EmbeddedFile)");
    }

    return { format: "PDF Document", fields, activeContentFlags };
  }

  // 2. Office OOXML Forensics (DOCX / XLSX / PPTX)
  if (zipEntries && zipEntries.length > 0) {
    const isWord = zipEntries.some((e) => e.startsWith("word/"));
    const isExcel = zipEntries.some((e) => e.startsWith("xl/"));
    const isPpt = zipEntries.some((e) => e.startsWith("ppt/"));

    if (isWord || isExcel || isPpt) {
      const format = isWord
        ? "Microsoft Word (OOXML)"
        : isExcel
          ? "Microsoft Excel (OOXML)"
          : "Microsoft PowerPoint (OOXML)";
      const fields: DocumentMetadataField[] = [
        { label: "Total Komponen Arsip", value: `${zipEntries.length} bagian internal` },
        {
          label: "Metadata Core (docProps/core.xml)",
          value: zipEntries.includes("docProps/core.xml") ? "Tersedia di arsip" : "Tidak ditemukan",
        },
      ];
      const mediaCount = zipEntries.filter((e) => /\/media\//i.test(e)).length;
      if (mediaCount > 0) {
        fields.push({ label: "Media Tersemat", value: `${mediaCount} berkas gambar/media` });
      }

      const activeContentFlags: string[] = [];
      if (zipEntries.some((e) => /vbaProject\.bin/i.test(e))) {
        activeContentFlags.push("Ditemukan VBA Macro (vbaProject.bin) di dalam dokumen Office");
      }
      if (zipEntries.some((e) => /externalLink/i.test(e))) {
        activeContentFlags.push("Dokumen merujuk tautan eksternal (externalLink) yang rawan phishing/DDE");
      }
      if (zipEntries.some((e) => /activeX/i.test(e))) {
        activeContentFlags.push("Dokumen memuat objek ActiveX tersemat");
      }

      return { format, fields, activeContentFlags };
    }
  }

  // 3. JPEG / EXIF Forensics
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    const fields: DocumentMetadataField[] = [];
    const activeContentFlags: string[] = [];
    const headerWindow = buffer.subarray(0, Math.min(buffer.length, 65536)).toString("latin1");

    const hasExif = headerWindow.includes("Exif\0\0");
    fields.push({
      label: "Header EXIF",
      value: hasExif ? "Terdeteksi (metadata kamera/perangkat tersimpan)" : "Bersih / tidak ada EXIF",
    });

    const dateMatch = headerWindow.match(/\b(20\d{2}:\d{2}:\d{2}\s+\d{2}:\d{2}:\d{2})\b/);
    if (dateMatch?.[1]) {
      fields.push({ label: "Waktu Pengambilan Foto (EXIF)", value: dateMatch[1] });
    }

    const softwareMatch = headerWindow.match(
      /\b(Adobe Photoshop[^\0]{0,40}|GIMP[^\0]{0,30}|Canva[^\0]{0,30}|Apple iOS[^\0]{0,30}|Samsung[^\0]{0,30}|Google[^\0]{0,30})\b/i,
    );
    if (softwareMatch?.[1]) {
      fields.push({
        label: "Perangkat / Aplikasi EXIF",
        value: softwareMatch[1].replace(/[^\x20-\x7e]/g, "").trim(),
      });
    }

    if (/GPSInfo|GPSLatitude|GPS\0/i.test(headerWindow)) {
      activeContentFlags.push("Terdeteksi penanda metadata GPS di header foto (risiko kebocoran lokasi)");
    }

    return { format: "JPEG Image (EXIF)", fields, activeContentFlags };
  }

  // 4. PNG Chunk Forensics
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    const fields: DocumentMetadataField[] = [];
    let offset = 8;
    while (offset + 12 <= Math.min(buffer.length, 256 * 1024) && fields.length < 10) {
      const length = buffer.readUInt32BE(offset);
      const chunkType = buffer.subarray(offset + 4, offset + 8).toString("ascii");
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd > buffer.length) break;

      if (chunkType === "tEXt" && length > 2 && length < 512) {
        const chunkStr = buffer.subarray(dataStart, dataEnd).toString("latin1");
        const sepIdx = chunkStr.indexOf("\0");
        if (sepIdx > 0) {
          const key = chunkStr.slice(0, sepIdx).trim();
          const val = chunkStr.slice(sepIdx + 1).trim();
          if (key && val) {
            fields.push({ label: `PNG tEXt: ${key}`, value: val.slice(0, 120) });
          }
        }
      }
      offset = dataEnd + 4;
    }

    if (fields.length > 0) {
      return { format: "PNG Image Metadata", fields, activeContentFlags: [] };
    }
  }

  return null;
}

function dedupeCapped(items: string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const cleaned = raw.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= max) break;
  }
  return out;
}

export function extractForensicStrings(inspectText: string): ForensicStringsSummary {
  const regMatches =
    inspectText.match(
      /\b(?:HKEY_LOCAL_MACHINE|HKEY_CURRENT_USER|HKLM|HKCU|SOFTWARE\\Microsoft)\\[A-Za-z0-9_\\.\-\s]{4,90}/gi,
    ) ?? [];

  const pathMatches =
    inspectText.match(
      /(?:[A-Z]:\\(?:Windows|Users|ProgramData|Program Files|Temp)[^\x00-\x1f"'<>|]{2,90}|%(?:APPDATA|TEMP|LOCALAPPDATA|USERPROFILE|SYSTEMROOT)%\\[^\x00-\x1f"'<>|]{2,80}|\/(?:etc|tmp|var|usr\/bin)\/[A-Za-z0-9_.\-/]{3,70})/gi,
    ) ?? [];

  const cmdMatches =
    inspectText.match(
      /\b(?:powershell(?:\.exe)?|cmd(?:\.exe)?|certutil(?:\.exe)?|bitsadmin(?:\.exe)?|schtasks(?:\.exe)?|wmic(?:\.exe)?|reg(?:\.exe)?\s+(?:add|delete)|mshta(?:\.exe)?|rundll32(?:\.exe)?)\s+[^\r\n\x00-\x1f]{3,110}/gi,
    ) ?? [];

  const emailMatches =
    inspectText.match(/\b[A-Za-z0-9._%+-]{2,40}@[A-Za-z0-9.-]{2,40}\.[A-Za-z]{2,10}\b/g) ??
    [];

  const b64Matches =
    inspectText.match(/\b[A-Za-z0-9+/]{52,160}={0,2}\b/g)?.filter((s) => {
      // Require mixed case + digits so plain English words or hex-only runs aren't flagged.
      return /[A-Z]/.test(s) && /[a-z]/.test(s) && /\d/.test(s);
    }) ?? [];

  const registryKeys = dedupeCapped(regMatches, 12);
  const filePaths = dedupeCapped(pathMatches, 12);
  const commands = dedupeCapped(cmdMatches, 12);
  const emails = dedupeCapped(emailMatches, 10);
  const base64Blobs = dedupeCapped(b64Matches, 6);

  return {
    totalArtifacts:
      registryKeys.length +
      filePaths.length +
      commands.length +
      emails.length +
      base64Blobs.length,
    registryKeys,
    filePaths,
    commands,
    emails,
    base64Blobs,
  };
}

export function buildForensicChainOfCustody(params: {
  sha256: string;
  sha1?: string | null;
  md5?: string | null;
  acquisitionMethod: "binary_upload" | "hash_lookup";
}): ForensicChainOfCustody {
  return {
    evidenceId: `EVD-MAL-${params.sha256.slice(0, 12).toUpperCase()}`,
    acquiredAtUtc: new Date().toISOString(),
    sha256: params.sha256,
    sha1: params.sha1 ?? null,
    md5: params.md5 ?? null,
    acquisitionMethod: params.acquisitionMethod,
  };
}
