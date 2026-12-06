import { afterEach, describe, expect, it, vi } from "vitest";
import { safeReportFileName } from "@/components/reports/html-snapshot";
import { setEmailTransportForTests } from "@/lib/email/client";
import { resetEmailConfigCache } from "@/lib/email/config";
import { renderEmail } from "@/lib/email/layout";
import { buildWelcomeEmail, sendWelcomeEmail, type NewAnalyst } from "@/lib/email/welcome";

const analyst: NewAnalyst = {
  id: "u1",
  email: "sari@instansi.go.id",
  fullName: "Sari <b>Wulandari</b>",
  department: "Diskominfo",
  role: "soc_analyst",
};

afterEach(() => {
  vi.unstubAllEnvs();
  resetEmailConfigCache();
  setEmailTransportForTests(null);
});

describe("renderEmail branded parts", () => {
  it("renders eyebrow, badge, facts and preheader, escaped, with a plain-text twin", () => {
    const { html, text } = renderEmail({
      eyebrow: "Notifikasi",
      heading: "Judul",
      preheader: "Ringkas <x>",
      badge: { text: "Kritis", tone: "danger" },
      blocks: [{ text: "Isi" }],
      facts: [{ label: "Kode", value: "<CASE-1>" }],
    });
    expect(html).toContain("Notifikasi");
    expect(html).toContain("Kritis");
    expect(html).toContain("&lt;CASE-1&gt;");
    expect(html).toContain("Ringkas &lt;x&gt;");
    expect(html).not.toContain("<CASE-1>");
    expect(text).toContain("Kode: <CASE-1>");
    expect(html + text).not.toContain("—");
  });
});

describe("buildWelcomeEmail", () => {
  it("greets by first name, lists the account facts and links to the login page", () => {
    const email = buildWelcomeEmail(analyst, "https://guardians.my.id", new Date("2026-12-06T03:00:00Z"));
    expect(email.subject).toBe("[GUARDIANS] Selamat datang, akun analis Anda sudah aktif");
    expect(email.html).toContain("Selamat datang di GUARDIANS, Sari");
    expect(email.html).toContain("Sari &lt;b&gt;Wulandari&lt;/b&gt;");
    expect(email.html).toContain("Analis SOC");
    expect(email.html).toContain("https://guardians.my.id/login");
    expect(email.html).toContain('src="https://guardians.my.id/brand/guardians-mark-email.png"');
    expect(email.html).toContain('alt="GUARDIANS"');
    expect(email.text).toContain("Tidak merasa mendaftar?");
  });
});

describe("sendWelcomeEmail", () => {
  it("does nothing when email is not configured", async () => {
    const send = vi.fn();
    setEmailTransportForTests({ send });
    await sendWelcomeEmail(analyst);
    expect(send).not.toHaveBeenCalled();
  });

  it("sends only to the new analyst and never throws when the provider fails", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_123");
    vi.stubEnv("EMAIL_FROM", "GUARDIANS SOC <soc@guardians.my.id>");
    resetEmailConfigCache();
    const send = vi.fn().mockResolvedValueOnce({ id: "em_1" }).mockRejectedValueOnce(new Error("down"));
    setEmailTransportForTests({ send });

    await sendWelcomeEmail(analyst);
    expect(send.mock.calls[0]![1].to).toEqual(["sari@instansi.go.id"]);
    await expect(sendWelcomeEmail(analyst)).resolves.toBeUndefined();
  });
});

describe("safeReportFileName", () => {
  it("keeps only characters the report route accepts", () => {
    expect(safeReportFileName("Profil OSINT andi@mail.com 2026-12-06", "html")).toBe("Profil_OSINT_andi_mail.com_2026-12-06.html");
    expect(safeReportFileName("../../etc", "pdf")).toBe("etc.pdf");
    expect(safeReportFileName("???", "pdf")).toBe("Laporan_GUARDIANS.pdf");
  });
});
