import { describe, expect, it } from "vitest";
import { isAllowedDomain, isOrganisationDomain, normalizeDomainInput, parseAllowedDomains } from "@/features/data-breach/domain";
import { cleanUrl, detectHashType, maskPassword, maskPhone, normalizeBreachRows, normalizeStealerRows, readBreachRows, readStealerRows } from "@/features/data-breach/normalize";
import { buildBreachReport, conclusionFor } from "@/features/data-breach/report";
import { DEMO_DOMAIN, demoRows } from "@/features/data-breach/demo";
import type { BreachFinding, LeakRecord, Severity, SourceResult } from "@/features/data-breach/types";
import { buildBreachReportView, isBreachReport, MAX_PRINTED_FINDINGS, reportForPrint } from "@/features/data-breach/report-view";

const DOMAIN = "instansi.go.id";

describe("data breach domain", () => {
  it("parses the allowed list: trimmed, lowercased, no trailing dot, no empties, unique", () => {
    expect(parseAllowedDomains(" Instansi.GO.id., ,contoh.go.id,instansi.go.id ")).toEqual(["instansi.go.id", "contoh.go.id"]);
    expect(parseAllowedDomains(undefined)).toEqual([]);
  });

  it("normalizes typed input to a bare lowercase hostname", () => {
    expect(normalizeDomainInput(" HTTPS://Instansi.GO.ID./login?x=1 ")).toBe("instansi.go.id");
    expect(normalizeDomainInput("mail.instansi.go.id:8443")).toBe("mail.instansi.go.id");
  });

  it.each(["10.0.0.1", "[::1]", "*.instansi.go.id", "admin@instansi.go.id", "localhost", ""])("refuses %j", value => {
    expect(normalizeDomainInput(value)).toBeNull();
  });

  it("tells an organisation's domain from a public suffix", () => {
    expect(isOrganisationDomain("instansi.go.id")).toBe(true);
    expect(isOrganisationDomain("mail.instansi.go.id")).toBe(true);
    for (const suffix of ["go.id", "co.id", "ac.id"]) expect(isOrganisationDomain(suffix)).toBe(false);
  });

  it("allows a listed domain and its subdomains only", () => {
    const allowed = ["instansi.go.id"];
    expect(isAllowedDomain("instansi.go.id", allowed)).toBe(true);
    expect(isAllowedDomain("mail.instansi.go.id", allowed)).toBe(true);
    expect(isAllowedDomain("instansi.go.id.evil.com", allowed)).toBe(false);
    expect(isAllowedDomain("evilinstansi.go.id", allowed)).toBe(false);
    expect(isAllowedDomain("instansi.go.id", [])).toBe(false);
  });
});

describe("data breach normalize", () => {
  it("masks passwords to their first and last character plus the length", () => {
    expect(maskPassword("hunter22")).toEqual({ masked: "h••••••2", length: 8 });
    expect(maskPassword("abc12")).toEqual({ masked: "•••••", length: 5 });
  });

  it("masks phones to the first 4 and last 3 digits", () => {
    expect(maskPhone("+62 812-3456-7890")).toBe("+6281••••••890");
    expect(maskPhone("081234567890")).toBe("0812•••••890");
  });

  it.each([
    ["$2b$10$abcdefghijklmnopqrstuv", "bcrypt"],
    ["5f4dcc3b5aa765d61d8327deb882cf99", "md5"],
    ["5baa61e4c9b93f3f0682250b6cf8331b7ee68fd8", "sha1"],
    ["5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8", "sha256"],
    ["abc", "lainnya"],
  ])("detects the hash type of %s", (value, type) => {
    expect(detectHashType(value)).toBe(type);
  });

  it("keeps scheme, host and path of a URL only", () => {
    expect(cleanUrl("https://mail.instansi.go.id/login?token=x#a")).toBe("https://mail.instansi.go.id/login");
    expect(cleanUrl("javascript:alert(1)")).toBeNull();
  });

  it("reads breach fields case-insensitively under their aliases", () => {
    const [record] = normalizeBreachRows([{ Email: "Budi@Instansi.go.id", Password: "rahasia123", Name: "Budi", Phone: "081234567890",
      Address: "Jl. X", DOB: "1990-01-01", source_db: "ExampleLeak 2023", date: "2023-04-01" }], DOMAIN);
    expect(record).toMatchObject({ source: "breach_db", account: "budi@instansi.go.id", password: "rahasia123", name: "Budi", origin: "ExampleLeak 2023", date: "2023-04-01" });
    expect(record!.dataTypes).toEqual(expect.arrayContaining(["email", "kata_sandi", "nama", "telepon", "alamat", "tanggal_lahir"]));
  });

  it("types unknown fields as lainnya and drops their values", () => {
    const records = normalizeBreachRows([{ email: "a@instansi.go.id", favourite_color: "blue" }], DOMAIN);
    expect(records[0]!.dataTypes).toContain("lainnya");
    expect(JSON.stringify(records)).not.toContain("blue");
  });

  it("records a hash type instead of a password", () => {
    const [record] = normalizeBreachRows([{ email: "a@instansi.go.id", hash: "5f4dcc3b5aa765d61d8327deb882cf99" }], DOMAIN);
    expect(record!.hashType).toBe("md5");
    expect(record!.dataTypes).toContain("hash");
    expect(record!.password).toBeUndefined();
  });

  it("drops rows that do not belong to the domain", () => {
    expect(normalizeBreachRows([{ email: "x@gmail.com", password: "secret99" }, { email: "y@evilinstansi.go.id" }], DOMAIN)).toEqual([]);
  });

  it.each(["", null, "N/A", "-"])("does not count %j as a leaked password", value => {
    const [record] = normalizeBreachRows([{ email: "a@instansi.go.id", password: value }], DOMAIN);
    expect(record!.password).toBeUndefined();
    expect(record!.dataTypes).not.toContain("kata_sandi");
  });

  it("reads infostealer rows as objects and as url:login:password lines", () => {
    const records = normalizeStealerRows([
      { url: "https://mail.instansi.go.id/login?sid=1", login: "andi@instansi.go.id", password: "P@ss:word1", date: "2025-11-02" },
      "https://mail.instansi.go.id/login:andi@instansi.go.id:Pass1234",
    ], DOMAIN);
    expect(records).toHaveLength(2);
    for (const record of records) expect(record).toMatchObject({ source: "stealer_logs", account: "andi@instansi.go.id", system: "https://mail.instansi.go.id/login" });
    expect(records.map(r => r.password)).toEqual(["P@ss:word1", "Pass1234"]);
    expect(records[0]!.date).toBe("2025-11-02");
  });

  it("keeps an infostealer row whose login is elsewhere but whose URL is on the domain", () => {
    const records = normalizeStealerRows([{ url: "https://sso.instansi.go.id/", login: "andi@gmail.com", password: "x12345678" }], DOMAIN);
    expect(records).toHaveLength(1);
    expect(records[0]!.system).toBe("https://sso.instansi.go.id");
  });
});

const ok = (id: SourceResult["id"], records = 1): SourceResult => ({ id, status: records ? "berhasil" : "tidak_ada_hasil", message: "", records });

function demoReport() {
  const rows = demoRows();
  const records = [...normalizeBreachRows(rows.breach, DEMO_DOMAIN), ...normalizeStealerRows(rows.stealer, DEMO_DOMAIN)];
  return { rows, records, report: buildBreachReport({ domain: DEMO_DOMAIN, demo: true, sources: [ok("breach_db", rows.breach.length), ok("stealer_logs", rows.stealer.length)], records, capped: false }) };
}

/** Plaintext passwords and phone numbers exactly as they appear in the raw demo rows. */
function rawSecrets(rows: { breach: unknown[]; stealer: unknown[] }) {
  const secrets: string[] = [];
  for (const row of [...rows.breach, ...rows.stealer]) {
    if (typeof row === "string") secrets.push(row.slice(row.lastIndexOf(":") + 1));
    else for (const [key, value] of Object.entries(row as Record<string, unknown>))
      if (/^(password|pass|phone)$/i.test(key) && typeof value === "string" && !/^[a-f0-9]{32}$|^\$2/i.test(value)) secrets.push(value);
  }
  return secrets;
}

describe("data breach report", () => {
  it("covers every severity from the demo rows, without unrelated rows or plaintext secrets", () => {
    const { rows, report } = demoReport();
    for (const severity of ["kritis", "tinggi", "sedang", "rendah"] as const) expect(report.counts[severity]).toBeGreaterThan(0);
    const json = JSON.stringify(report);
    expect(json).not.toContain("@gmail.com");
    const secrets = rawSecrets(rows);
    expect(secrets.length).toBeGreaterThan(5);
    for (const secret of secrets) expect(json).not.toContain(secret);
    expect(json).not.toMatch(/\d{9,}/);
  });

  it("grades severity from the strongest record of an account", () => {
    const base: Pick<LeakRecord, "dataTypes"> = { dataTypes: [] };
    const records: LeakRecord[] = [
      { ...base, source: "breach_db", account: "a@x.id", password: "secret123" },
      { ...base, source: "stealer_logs", account: "A@x.id", password: "other1234" },
      { ...base, source: "breach_db", account: "b@x.id", password: "secret123" },
      { ...base, source: "breach_db", account: "c@x.id", hashType: "md5" },
      { ...base, source: "breach_db", account: "d@x.id", name: "D" },
    ];
    const report = buildBreachReport({ domain: "x.id", demo: false, sources: [ok("breach_db"), ok("stealer_logs")], records, capped: false });
    const severity = Object.fromEntries(report.findings.map(f => [f.account, f.severity]));
    expect(severity).toEqual({ "a@x.id": "kritis", "b@x.id": "tinggi", "c@x.id": "sedang", "d@x.id": "rendah" });
    expect(report.findings.map(f => f.severity)).toEqual(["kritis", "tinggi", "sedang", "rendah"]);
  });

  it("flags a password shared by three accounts", () => {
    const { report } = demoReport();
    const shared = report.findings.filter(f => f.password?.sharedWith === 2);
    expect(shared.length).toBeGreaterThanOrEqual(2);
    expect(report.generalActions.some(a => /kata sandi bawaan|kata sandi default/i.test(a))).toBe(true);
  });

  it("asks for the UU PDP notice when the leak came from an internal system", () => {
    const { report } = demoReport();
    const notice = report.generalActions.find(a => a.includes("3×24 jam"));
    expect(notice).toContain("UU No. 27 Tahun 2022");
  });

  it("never concludes 'no leak' when a source did not answer", () => {
    expect(conclusionFor([ok("breach_db"), { id: "stealer_logs", status: "gangguan", message: "", records: 0 }], 0))
      .toMatchObject({ complete: false, text: expect.stringContaining("Hasil belum lengkap") });
    expect(conclusionFor([ok("breach_db"), { id: "stealer_logs", status: "gangguan", message: "", records: 0 }], 0).text).not.toContain("Tidak ditemukan");
    expect(conclusionFor([ok("breach_db", 0), ok("stealer_logs", 0)], 0)).toEqual({ complete: true, text: "Tidak ditemukan kebocoran untuk domain ini." });
  });

  it("numbers the report and counts every finding once", () => {
    const { report } = demoReport();
    expect(report.id).toMatch(/^DB-\d{8}-\d{4}-[0-9A-F]{4}$/);
    expect(Object.values(report.counts).reduce((a, b) => a + b, 0)).toBe(report.findings.length);
  });
});

describe("data breach printed report", () => {
  it("lays out the demo report: header, severity summary in order, general actions first", () => {
    const { report } = demoReport();
    const view = buildBreachReportView(report, "Analis Uji");
    expect(view.header).toMatchObject({ title: "Laporan Temuan Kebocoran Data", number: report.id, domain: DEMO_DOMAIN, analyst: "Analis Uji",
      classification: "RAHASIA — penggunaan internal", demo: true });
    expect(view.summary.map(s => s.severity)).toEqual(["kritis", "tinggi", "sedang", "rendah"]);
    expect(view.actionPlan[0]!.group).toBe("Tindakan umum");
    expect(view.limits.some(l => /disamarkan/i.test(l))).toBe(true);
  });

  it("prints at most 1,000 findings and says how many were left out", () => {
    const { report } = demoReport();
    const finding: BreachFinding = { account: "x", severity: "rendah", dataTypes: ["email"], hashTypes: [], systems: [], sources: ["X"], actions: [] };
    const big = { ...report, findings: Array.from({ length: 1200 }, (_, i) => ({ ...finding, account: `u${i}@instansi.example` })) };
    const view = buildBreachReportView(big, "Analis");
    expect(MAX_PRINTED_FINDINGS).toBe(1000);
    expect(view.findings).toHaveLength(1000);
    expect(view.omitted).toBe(200);
  });

  it("recognises a stored report", () => {
    expect(isBreachReport({})).toBe(false);
    expect(isBreachReport(demoReport().report)).toBe(true);
  });

  it("hands the printable page at most 1,000 findings, with the total and every severity's actions", () => {
    const { report } = demoReport();
    const make = (i: number, severity: Severity): BreachFinding => ({ account: `u${i}@instansi.example`, severity, dataTypes: ["email"], hashTypes: [], systems: [], sources: ["X"], actions: [`aksi ${severity}`] });
    const findings = [...Array.from({ length: 6000 }, (_, i) => make(i, "kritis")), ...Array.from({ length: 4000 }, (_, i) => make(6000 + i, "rendah"))];
    const copy = reportForPrint({ ...report, findings, counts: { kritis: 6000, tinggi: 0, sedang: 0, rendah: 4000 } });
    expect(copy.findings).toHaveLength(MAX_PRINTED_FINDINGS);
    expect(JSON.stringify(copy).length).toBeLessThan(1_000_000);
    const view = buildBreachReportView(copy, "Analis");
    expect(view.findings.length + view.omitted).toBe(10_000);
    expect(view.actionPlan.flatMap(g => g.items)).toContain("aksi rendah");
    expect(view.limits.some(l => l.includes("1000 akun pertama"))).toBe(true);
  });
});

describe("data breach final review fixes", () => {
  it("keeps a colon inside an infostealer password instead of shifting it into the account", () => {
    const records = normalizeStealerRows([
      "https://mail.instansi.go.id/login:andi@instansi.go.id:Pa:ss!word9",
      "mail.instansi.go.id/login:budi@instansi.go.id:x:y:z",
      "https://mail.instansi.go.id:8443/owa:cici@instansi.go.id:a:b",
      "android://Zm9v==@id.go.instansi.app/:dodi@instansi.go.id:p:q",
    ], DOMAIN);
    expect(records.map(r => [r.account, r.password])).toEqual([
      ["andi@instansi.go.id", "Pa:ss!word9"], ["budi@instansi.go.id", "x:y:z"], ["cici@instansi.go.id", "a:b"], ["dodi@instansi.go.id", "p:q"],
    ]);
    expect(records[0]!.system).toBe("https://mail.instansi.go.id/login");
    expect(records[2]!.system).toBe("https://mail.instansi.go.id:8443/owa");
  });

  it("reads email:password combo lines without a URL", () => {
    const [record] = normalizeStealerRows(["andi@instansi.go.id:Pa:ss"], DOMAIN);
    expect(record).toMatchObject({ account: "andi@instansi.go.id", password: "Pa:ss" });
    expect(record!.system).toBeUndefined();
  });

  it("counts rows it cannot read, apart from rows of other domains", () => {
    expect(readBreachRows([{ "Email Address": "budi@instansi.go.id", Password: "x1234567" }, "budi@instansi.go.id", { email: "x@gmail.com" }], DOMAIN))
      .toMatchObject({ records: [], unreadable: 2 });
    expect(readStealerRows(["garbage", "https://mail.instansi.go.id|andi|pw", { password: "x" }, { url: "https://facebook.com", login: "a@gmail.com", password: "p" }], DOMAIN))
      .toMatchObject({ records: [], unreadable: 3 });
  });

  it("does not call the result complete when rows were unreadable or the lookup was capped", () => {
    const unread = conclusionFor([{ ...ok("breach_db"), unreadable: 2 }, ok("stealer_logs", 0)], 0);
    expect(unread.complete).toBe(false);
    expect(unread.text).toContain("2 catatan Database kebocoran tidak terbaca");
    expect(unread.text).not.toContain("Tidak ditemukan");
    const capped = buildBreachReport({ domain: DOMAIN, demo: false, sources: [ok("breach_db"), ok("stealer_logs")], records: [], capped: true });
    expect(capped.complete).toBe(false);
    expect(capped.conclusion).toContain("dibatasi");
    expect(buildBreachReportView(capped, "Analis").limits.join(" ")).not.toMatch(/jalankan ulang/);
  });

  it("attaches unreadable counts to their source", () => {
    const report = buildBreachReport({ domain: DOMAIN, demo: false, sources: [ok("breach_db"), ok("stealer_logs")], records: [], capped: false, unreadable: { stealer_logs: 4 } });
    expect(report.sources.find(s => s.id === "stealer_logs")?.unreadable).toBe(4);
    expect(report.complete).toBe(false);
  });

  it.each(["N/A", "-", "null", "NULL"])("does not count the placeholder hash %j as a leaked hash", value => {
    const [record] = normalizeBreachRows([{ email: "a@instansi.go.id", password: "", hash: value }], DOMAIN);
    expect(record!.hashType).toBeUndefined();
    expect(record!.dataTypes).not.toContain("hash");
  });

  it("reads a numeric password as a leaked password", () => {
    const [breach] = normalizeBreachRows([{ email: "a@instansi.go.id", password: 123456 }], DOMAIN);
    expect(breach).toMatchObject({ password: "123456" });
    const [stealer] = normalizeStealerRows([{ url: "https://sso.instansi.go.id/", login: "a@instansi.go.id", password: 20242024 }], DOMAIN);
    expect(stealer).toMatchObject({ password: "20242024" });
  });

  it.each([
    "$P$BZ1aWv0PZr0lZ4Kq9yH2n3n3n3n3n3/", "$H$9IQRaTwmfeRo7ud9Fh4E2PdI0S3r.L0", "$1$saltsalt$qjXMvbEw8oaL.CzflDugX/",
    "$5$rounds=5000$usesomesillystri$KqJWpanXZHKq2BOB43TSaYhEWsQ1Lr5QNyPCDH/Tp.6",
    "$6$saltsalt$qFmFH.bQmmtXzyBY0s9v7Oicd2z4XSIecDzlB5KiA2/jctKu9YherTBoOgTLkVwgK4Uyka.eAl/D.d4R7MGwF0",
    "$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHQ$aGFzaGhhc2hoYXNo", "*2470C0C06DEE42FD1618BB99005ADCA2EC9D1E19", "a".repeat(128),
  ])("treats %s in a password field as a hash, not a plaintext password", value => {
    const [record] = normalizeBreachRows([{ email: "a@instansi.go.id", password: value }], DOMAIN);
    expect(record!.password).toBeUndefined();
    expect(record!.dataTypes).toContain("hash");
  });

  const pw = (account: string, password: string, date?: string): LeakRecord => ({ source: "breach_db", account, password, dataTypes: [], ...(date ? { date } : {}) });

  it("says a shown password is shared only when that password is the shared one", () => {
    const records = [pw("a@x.id", "Bawaan2020!", "2020-01-01"), pw("a@x.id", "Unik#2024a", "2024-01-01"), pw("b@x.id", "Bawaan2020!"), pw("c@x.id", "Bawaan2020!")];
    const report = buildBreachReport({ domain: "x.id", demo: false, sources: [ok("breach_db"), ok("stealer_logs", 0)], records, capped: false });
    expect(Object.fromEntries(report.findings.map(f => [f.account, f.password?.sharedWith]))).toEqual({ "a@x.id": 0, "b@x.id": 2, "c@x.id": 2 });
  });

  it("still flags a default password shared by three accounts when none of them shows it", () => {
    const records = ["a@x.id", "b@x.id", "c@x.id"].flatMap((account, i) => [pw(account, "Bawaan2020!", "2020-01-01"), pw(account, `Unik#${i}2024`, "2024-01-01")]);
    const report = buildBreachReport({ domain: "x.id", demo: false, sources: [ok("breach_db"), ok("stealer_logs", 0)], records, capped: false });
    expect(report.findings.every(f => f.password?.sharedWith === 0)).toBe(true);
    expect(report.generalActions.some(a => /kata sandi bawaan/i.test(a))).toBe(true);
  });
});
