import { z } from "zod";
import { scanWithMaigret, type MaigretOptions } from "./maigret";
import { scanWithSherlock } from "./sherlock";
import { mergeIdentityReports } from "./identity-merge";
import { addEdge, addNode, expandEmail, expandPhone, isInternalEmailDomain, mergeSources, phoneDetail, phoneMetadata, shortHash, type ContactLookupOptions, type Expansion } from "./contact-osint";
import type { IdentityKind, IdentityReport } from "@/features/identity-osint/types";
import { checkRegistrations, type RegistrationOptions } from "./registration-check";
import { runUserScanner, startUserScanner, type UserScannerOptions } from "./user-scanner";
import { IDENTITY_TOOL_IDS, USERNAME_SEARCH_TOOLS, legacyTools, type IdentityToolId } from "@/features/identity-osint/tools";

export { markCombinedCorroboration } from "@/features/identity-osint/graph-evidence";

export const IdentityRequestSchema = z.object({
  target: z.string().trim().min(2, "Isi username, email, atau nomor telepon.").max(254)
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), "Input mengandung karakter tidak valid."),
  kind: z.enum(["auto", "username", "email", "phone"]).default("auto"),
  includeAi: z.boolean().default(true),
  includeSocialProviders: z.boolean().optional(),
  /** holehe (email) / ignorant (phone): which platforms report the contact as registered. */
  includeRegistrations: z.boolean().default(true),
  /** Optional extra inputs searched together with the target and joined into one graph. */
  email: z.string().trim().max(254).optional().transform(v => v || undefined),
  phone: z.string().trim().max(32).optional().transform(v => v || undefined),
  /** Tools to run (picker). When given, the booleans above no longer select tools; see resolveIdentityTools. */
  tools: z.array(z.enum(IDENTITY_TOOL_IDS)).max(40).optional().transform(v => v && [...new Set(v)]),
}).superRefine(({ target, kind, email, phone, tools }, ctx) => {
  const resolved = resolveIdentityKind(target, kind);
  if (tools && resolved === "username" && !tools.some(t => USERNAME_SEARCH_TOOLS.includes(t))) {
    ctx.addIssue({ code: "custom", message: "Pilih minimal satu tool pencarian username: Maigret, Sherlock, atau user-scanner.", path: ["tools"] });
  }
  if (email && !z.string().email().safeParse(email).success) ctx.addIssue({ code: "custom", message: "Format email tambahan tidak valid.", path: ["email"] });
  if (phone && (!/^\+?[\d\s().-]+$/.test(phone) || phone.replace(/\D/g, "").length < 7 || phone.replace(/\D/g, "").length > 15)) {
    ctx.addIssue({ code: "custom", message: "Nomor tambahan harus 7–15 digit, misalnya +6281234567890.", path: ["phone"] });
  }
  if (email && resolved === "email") ctx.addIssue({ code: "custom", message: "Target utama sudah berupa email; isi email tambahan hanya bila target utama username atau nomor.", path: ["email"] });
  if (phone && resolved === "phone") ctx.addIssue({ code: "custom", message: "Target utama sudah berupa nomor; isi nomor tambahan hanya bila target utama username atau email.", path: ["phone"] });
  if (resolved === "email" && !z.string().email().safeParse(target).success) {
    ctx.addIssue({ code: "custom", message: "Format email tidak valid.", path: ["target"] });
  }
  if (resolved === "phone" && (!/^\+?[\d\s().-]+$/.test(target) || target.replace(/\D/g, "").length < 7 || target.replace(/\D/g, "").length > 15)) {
    ctx.addIssue({ code: "custom", message: "Gunakan nomor 7–15 digit, misalnya +6281234567890.", path: ["target"] });
  }
  if (resolved === "username" && (!/^[\p{L}\p{N}_.-]{2,100}$/u.test(target) || target.startsWith("-"))) {
    ctx.addIssue({ code: "custom", message: "Username harus 2-100 karakter tanpa spasi; gunakan huruf, angka, titik, garis bawah, atau tanda hubung.", path: ["target"] });
  }
});

/** The tools this request runs: `tools` when given, else what the legacy booleans selected (Telegram, MCP). */
export function resolveIdentityTools(parsed: z.output<typeof IdentityRequestSchema>): ReadonlySet<IdentityToolId> {
  return new Set(parsed.tools ?? legacyTools(parsed));
}

export function resolveIdentityKind(target: string, kind: "auto" | IdentityKind): IdentityKind {
  if (kind !== "auto") return kind;
  if (target.includes("@")) return "email";
  return /^\+?[\d\s().-]+$/.test(target) ? "phone" : "username";
}

interface LookupOptions extends MaigretOptions, Pick<ContactLookupOptions, "fetchImpl" | "resolveMx" | "gravatarApiKey" | "defaultCountry"> {
  internalDomains?: string[]; runSherlock?: MaigretOptions["run"]; registrations?: RegistrationOptions; userScanner?: UserScannerOptions;
  /** Selected tools; undefined runs every tool. Registrations and user-scanner follow their own `enabled` options. */
  tools?: ReadonlySet<IdentityToolId>;
}
const uses = (options: LookupOptions, tool: IdentityToolId) => !options.tools || options.tools.has(tool);
const NO_EXPANSION: Expansion = { sources: [], searches: [] };

/**
 * Search the primary target, then any extra email/phone into the SAME graph. Extra inputs get the
 * same node ids the profile pivot uses, so an account that publishes the supplied email/number
 * connects to it automatically (recorded as corroboration). The analyst-supplied link itself is
 * "input" evidence and never counts as proof that the inputs belong together.
 */
export async function lookupIdentity(input: z.input<typeof IdentityRequestSchema>, options: LookupOptions = {}): Promise<IdentityReport> {
  const parsed = IdentityRequestSchema.parse(input);
  // user-scanner on the extra email takes minutes: start it now, alongside the primary lookup, and merge it
  // below. Run after the primary lookup, the two scans together exceed the request budget.
  const extraEmail = parsed.email?.toLowerCase();
  const emailScan = extraEmail && !isInternalEmailDomain(extraEmail.split("@")[1]!, options.internalDomains)
    ? startUserScanner("email", extraEmail, options.userScanner) : undefined;
  const report = await lookupSingle(parsed, options);
  if (!parsed.email && !parsed.phone) return report;
  const inputs: NonNullable<IdentityReport["combined"]>["inputs"] = [];
  const contactOptions = { signal: options.signal, fetchImpl: options.fetchImpl, resolveMx: options.resolveMx, gravatarApiKey: options.gravatarApiKey, internalDomains: options.internalDomains };
  const tasks: Promise<Expansion>[] = [];
  if (parsed.email) {
    const email = parsed.email.toLowerCase();
    const id = addNode(report, { id: `email-${shortHash(email)}`, label: email, kind: "email", evidence: "input", source: "Input gabungan", detail: "Email yang diberikan analis bersama target utama. Hubungan dengan target belum terverifikasi sampai ada akun yang mempublikasikannya." });
    addEdge(report, "target", id, "dicari bersama (input analis)", "input");
    inputs.push({ kind: "email", value: email, nodeId: id });
    if (isInternalEmailDomain(email.split("@")[1]!, options.internalDomains)) report.sources.push({ name: "Email tambahan", status: "blocked", message: "Email domain internal tidak dikirim ke layanan publik." });
    else tasks.push(uses(options, "contact_lookup") ? expandEmail(report, id, email, contactOptions) : Promise.resolve(NO_EXPANSION), checkRegistrations(report, id, { kind: "email", value: email }, options.registrations).then(() => ({ sources: [], searches: [] })),
      runUserScanner(report, id, "email", email, options.userScanner, emailScan).then(() => ({ sources: [], searches: [] })));
  }
  if (parsed.phone) {
    const meta = phoneMetadata(parsed.phone, options.defaultCountry);
    if (!meta) report.sources.push({ name: "Nomor tambahan", status: "empty", message: "Nomor tambahan tidak valid menurut rencana penomoran negara. Sertakan kode negara untuk nomor luar negeri." });
    else {
      const id = addNode(report, { id: `phone-${shortHash(meta.e164)}`, label: meta.e164, kind: "phone_info", evidence: "input", source: "Input gabungan", detail: `Nomor yang diberikan analis bersama target utama. ${phoneDetail(meta)}` });
      addEdge(report, "target", id, "dicari bersama (input analis)", "input");
      inputs.push({ kind: "phone", value: meta.e164, nodeId: id });
      tasks.push(Promise.resolve(expandPhone(report, id, meta, true)), checkRegistrations(report, id, { kind: "phone", meta }, options.registrations).then(() => ({ sources: [], searches: [] })));
    }
  }
  for (const expansion of await Promise.all(tasks)) {
    report.sources.push(...expansion.sources);
    for (const search of expansion.searches) if (!report.searches.some(s => s.url === search.url)) report.searches.push(search);
  }
  report.sources = mergeSources(report.sources);
  report.combined = { inputs, corroborated: [] };
  report.notices.push("Pencarian gabungan: username, email, dan nomor ditampilkan dalam satu graph. Garis \"dicari bersama\" hanya berarti input diberikan bersamaan; keterkaitan dianggap kuat hanya bila akun publik mempublikasikan email/nomor tersebut atau ditautkan sumber API ke beberapa input.");
  return report;
}

async function lookupSingle(parsed: z.output<typeof IdentityRequestSchema>, options: LookupOptions): Promise<IdentityReport> {
  const kind = resolveIdentityKind(parsed.target, parsed.kind);
  const target = kind === "email" ? parsed.target.toLowerCase() : parsed.target;
  const report: IdentityReport = {
    kind, target, checkedAt: new Date().toISOString(),
    nodes: [{ id: "target", label: target, kind: "target", evidence: "input", source: "Input", detail: "Target pencarian; identitas belum diverifikasi." }],
    edges: [], sources: [], searches: [],
    notices: ["Kecocokan menurut Maigret/Sherlock adalah kandidat, bukan bukti identitas. URL akun yang sama digabung tanpa menghilangkan sumber; akun berbeda tidak digabung hanya karena username sama."],
  };
  const blocked = (message: string) => {
    report.sources.push({ name: "Maigret + Sherlock", status: "blocked", message });
    return report;
  };
  if (kind === "email") {
    if (isInternalEmailDomain(target.split("@")[1]!, options.internalDomains)) return blocked("Email domain internal tidak dikirim ke layanan publik.");
    report.notices = ["Akun yang ditampilkan ditautkan ke email melalui Gravatar atau email publik GitHub. Email tidak diubah menjadi username dan Maigret/Sherlock tidak dijalankan. Hubungan ini perlu verifikasi analis."];
    const [expansion] = await Promise.all([
      uses(options, "contact_lookup")
        ? expandEmail(report, "target", target, { signal: options.signal, fetchImpl: options.fetchImpl, resolveMx: options.resolveMx, gravatarApiKey: options.gravatarApiKey, internalDomains: options.internalDomains })
        : Promise.resolve(NO_EXPANSION),
      checkRegistrations(report, "target", { kind: "email", value: target }, options.registrations),
      runUserScanner(report, "target", "email", target, options.userScanner),
    ]);
    report.sources.push(...expansion.sources);
    report.searches.push(...expansion.searches);
    return report;
  }
  if (kind === "phone") {
    const meta = phoneMetadata(target, options.defaultCountry);
    report.notices = ["Nomor telepon tidak diubah menjadi username. Metadata negara dan jenis nomor dihitung offline; tidak ada basis data pemilik nomor yang dipanggil."];
    if (!meta) {
      report.sources.push({ name: "Metadata nomor", status: "empty", message: "Nomor tidak valid menurut rencana penomoran negara. Untuk nomor luar negeri sertakan kode negara, misalnya +44…" });
      return report;
    }
    report.nodes[0]!.label = meta.e164;
    report.target = meta.e164;
    const expansion = expandPhone(report, "target", meta, true);
    await checkRegistrations(report, "target", { kind: "phone", meta }, options.registrations);
    report.sources.push(...expansion.sources);
    report.searches.push(...expansion.searches);
    return report;
  }
  const query = JSON.stringify(target);
  report.searches = [{ label: "Web publik", url: "https://www.google.com/search?q=" + encodeURIComponent(query) }];
  // user-scanner runs in parallel with Maigret/Sherlock and is merged after their reports are combined.
  const userScan = startUserScanner("username", target, options.userScanner);
  // Only the selected engines run; a username search may also rely on user-scanner alone.
  const engines = ([["Maigret", () => scanWithMaigret(structuredClone(report), options)], ["Sherlock", () => scanWithSherlock(structuredClone(report), { signal: options.signal, run: options.runSherlock })]] as const)
    .filter(([name]) => uses(options, name === "Maigret" ? "maigret" : "sherlock"));
  const results = await Promise.allSettled(engines.map(([, scan]) => scan()));
  const reports = results.map((result, index) => result.status === "fulfilled" ? result.value : { ...report, sources: [{ name: engines[index]![0], status: "unavailable" as const, message: "Mesin pencarian belum tersedia; hasil mesin lain tetap ditampilkan." }] });
  const merged = mergeIdentityReports(report,reports);
  if (userScan) await runUserScanner(merged, "target", "username", target, options.userScanner, userScan);
  return merged;
}
