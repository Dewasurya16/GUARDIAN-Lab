import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailNotConfiguredError, EmailSendError, sendEmail, setEmailTransportForTests, type EmailTransport } from "@/lib/email/client";
import { parseEmailConfig, resetEmailConfigCache } from "@/lib/email/config";
import { escapeHtml, maskEmail, renderEmail } from "@/lib/email/layout";
import { EMAIL_LOGO_CONTENT_ID, EMAIL_LOGO_PNG_BASE64 } from "@/lib/email/logo";

const CONFIGURED = { RESEND_API_KEY: "re_test_123", EMAIL_FROM: "GUARDIANS SOC <soc@instansi.go.id>", APP_URL: "https://soc.instansi.go.id/" };

function useEnv(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
  resetEmailConfigCache();
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetEmailConfigCache();
  setEmailTransportForTests(null);
});

describe("parseEmailConfig", () => {
  it("is off when the key or sender is missing", () => {
    expect(parseEmailConfig({})).toBeNull();
    expect(parseEmailConfig({ RESEND_API_KEY: "re_x" })).toBeNull();
    expect(parseEmailConfig({ RESEND_API_KEY: "  ", EMAIL_FROM: "soc@instansi.go.id" })).toBeNull();
  });

  it("reads a full configuration and trims the trailing slash of APP_URL", () => {
    // A leftover EMAIL_BRIEFING_TIME from an older .env is ignored: the daily summary email is gone.
    expect(parseEmailConfig({ ...CONFIGURED, EMAIL_BRIEFING_TIME: "7 pagi" })).toEqual({
      apiKey: "re_test_123",
      from: "GUARDIANS SOC <soc@instansi.go.id>",
      appUrl: "https://soc.instansi.go.id",
    });
  });

  it("throws on a malformed key or sender instead of silently disabling email", () => {
    expect(() => parseEmailConfig({ ...CONFIGURED, RESEND_API_KEY: "sk_wrong" })).toThrow(/RESEND_API_KEY/);
    expect(() => parseEmailConfig({ ...CONFIGURED, EMAIL_FROM: "GUARDIANS" })).toThrow(/EMAIL_FROM/);
  });
});

describe("layout helpers", () => {
  it("escapes every HTML-significant character", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });

  it("masks addresses down to the first letter and domain", () => {
    expect(maskEmail("andi.pratama@instansi.go.id")).toBe("a***@instansi.go.id");
    expect(maskEmail("not-an-address")).toBe("***");
  });

  it("renders dynamic text escaped in HTML and verbatim in the text part", () => {
    const email = renderEmail({
      heading: "Kasus <baru>",
      blocks: [{ text: "Baris 1\nBaris <2>" }],
      action: { label: "Buka kasus", url: "https://soc.instansi.go.id/dashboard/kasus/1?a=1&b=2" },
    });
    expect(email.html).toContain("Kasus &lt;baru&gt;");
    expect(email.html).toContain("Baris 1<br>Baris &lt;2&gt;");
    expect(email.html).toContain('href="https://soc.instansi.go.id/dashboard/kasus/1?a=1&amp;b=2"');
    expect(email.html).not.toContain("<baru>");
    expect(email.text).toContain("Baris <2>");
    expect(email.text).toContain("Buka kasus: https://soc.instansi.go.id/dashboard/kasus/1?a=1&b=2");
  });

  it("always shows the logo from the message itself, even without a public app URL", () => {
    for (const appUrl of [undefined, "http://localhost:3000", "https://guardians.my.id"]) {
      const { html } = renderEmail({ heading: "Uji", blocks: [{ text: "x" }], appUrl });
      expect(html).toContain(`src="cid:${EMAIL_LOGO_CONTENT_ID}"`);
      expect(html).not.toContain("/brand/guardians-mark-email.png");
    }
  });
});

describe("inline logo", () => {
  it("is the real brand PNG", () => {
    const png = Buffer.from(EMAIL_LOGO_PNG_BASE64, "base64");
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(png.equals(fs.readFileSync(path.join(process.cwd(), "public/brand/guardians-mark-email.png")))).toBe(true);
  });

  it("is attached once, inline, to every message that shows it, next to other attachments", async () => {
    useEnv(CONFIGURED);
    const send = vi.fn<EmailTransport["send"]>().mockResolvedValue({ id: "em_logo" });
    setEmailTransportForTests({ send });
    const { html, text } = renderEmail({ heading: "Uji", blocks: [{ text: "x" }] });
    const report = { filename: "laporan.pdf", content: Buffer.from("%PDF-1.4") };
    await sendEmail({ to: ["a@instansi.go.id"], subject: "Uji", html, text, attachments: [report] });
    const files = send.mock.calls[0]![1].attachments ?? [];
    expect(files).toContainEqual(report);
    const logos = files.filter((file) => file.contentId === EMAIL_LOGO_CONTENT_ID);
    expect(logos).toHaveLength(1);
    expect(logos[0]!.filename).toBe("guardians-logo.png");
    expect(logos[0]!.contentType).toBe("image/png");
  });

  it("uses editorial light mineral canvas with dark brand header and logo in header and footer", () => {
    const { html, text } = renderEmail({
      eyebrow: "Laporan Pemeriksaan",
      heading: "Laporan Analisis Phishing",
      badge: { text: "Siap diteruskan ke tim", tone: "info" },
      blocks: [
        { text: "Halo Analis," },
        { text: "Simpan di penyimpanan instansi.", tone: "muted" },
      ],
      facts: [{ label: "Lampiran", value: "Laporan.pdf" }],
      action: { label: "Buka Command Center", url: "https://guardians.my.id/dashboard/command" },
      appUrl: "https://guardians.my.id",
    });
    expect(html).toContain("bgcolor=\"#ECEFE9\"");
    const cidMatches = html.match(new RegExp(`src="cid:${EMAIL_LOGO_CONTENT_ID}"`, "g")) ?? [];
    expect(cidMatches.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain("Security Operations Center");
    expect(html + text).not.toContain("—");
  });

  it("is not attached to a message that does not show it", async () => {
    useEnv(CONFIGURED);
    const send = vi.fn<EmailTransport["send"]>().mockResolvedValue({ id: "em_plain" });
    setEmailTransportForTests({ send });
    await sendEmail({ to: ["a@instansi.go.id"], subject: "Uji", html: "<p>x</p>", text: "x" });
    expect(send.mock.calls[0]![1].attachments ?? []).toHaveLength(0);
  });
});

describe("sendEmail", () => {
  const message = { subject: "Uji", html: "<p>x</p>", text: "x" };

  it("refuses when email is not configured", async () => {
    useEnv({ RESEND_API_KEY: "", EMAIL_FROM: "" });
    await expect(sendEmail({ ...message, to: ["a@instansi.go.id"] })).rejects.toBeInstanceOf(EmailNotConfiguredError);
  });

  it("sends nothing when there are no recipients", async () => {
    useEnv(CONFIGURED);
    const send = vi.fn<EmailTransport["send"]>();
    setEmailTransportForTests({ send });
    await expect(sendEmail({ ...message, to: [] })).resolves.toEqual({ ids: [] });
    expect(send).not.toHaveBeenCalled();
  });

  it("splits large recipient lists into batches of 50", async () => {
    useEnv(CONFIGURED);
    const send = vi.fn<EmailTransport["send"]>().mockImplementation(async (_config, email) => ({ id: `id_${email.to.length}` }));
    setEmailTransportForTests({ send });
    const to = Array.from({ length: 120 }, (_, index) => `analis${index}@instansi.go.id`);
    await expect(sendEmail({ ...message, to })).resolves.toEqual({ ids: ["id_50", "id_50", "id_20"] });
    expect(send.mock.calls[0]?.[0].from).toBe("GUARDIANS SOC <soc@instansi.go.id>");
  });

  it("wraps transport failures in EmailSendError", async () => {
    useEnv(CONFIGURED);
    setEmailTransportForTests({ send: async () => { throw new Error("network down"); } });
    await expect(sendEmail({ ...message, to: ["a@instansi.go.id"] })).rejects.toBeInstanceOf(EmailSendError);
  });
});
