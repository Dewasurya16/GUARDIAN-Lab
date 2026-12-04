import { describe, expect, it } from "vitest";
import { checkDomain, normalizeDomain } from "@/features/qr-phishing/lookalike";
import { parseQrContent } from "@/features/qr-phishing/parse-qr-content";

const OFFICIAL = ["contohbank.co.id", "dinas.go.id"];
const check = (url: string) => checkDomain(url, OFFICIAL);

describe("normalizeDomain", () => {
  it("reduces a link or subdomain to the registered domain", () => {
    expect(normalizeDomain(" https://WWW.ContohBank.co.id/masuk ")).toBe("contohbank.co.id");
    expect(normalizeDomain("bukan domain")).toBeNull();
    expect(normalizeDomain("192.168.1.1")).toBeNull();
  });
});

describe("checkDomain", () => {
  it("accepts the official domain and its subdomains", () => {
    expect(check("https://layanan.dinas.go.id/x")).toEqual({ status: "official", official: "dinas.go.id" });
  });

  it.each([
    "https://c0ntohbank.co.id/",
    "https://contohbanl.co.id/",
    "https://contohabnk.co.id/",
    "https://contohbank.com/",
    "https://contohbank.co.id.verifikasi.xyz/",
    "https://masuk-dinas.xyz/",
  ])("flags %s as an imitation", (url) => {
    expect(check(url)?.status).toBe("imitation");
  });

  it("leaves unrelated domains alone", () => {
    expect(check("https://wikipedia.org/")).toEqual({ status: "unlisted" });
    expect(check("https://dinar.com/")).toEqual({ status: "unlisted" });
  });

  it("has nothing to say without a list or a domain name", () => {
    expect(checkDomain("https://contohbank.com/", [])).toBeNull();
    expect(check("http://10.0.0.1/")).toBeNull();
  });
});

describe("parseQrContent for non-web payloads", () => {
  it("reads SMS and email drafts in their common forms", () => {
    expect(parseQrContent("SMSTO:+62812000:Kirim OTP")).toEqual({
      kind: "message",
      channel: "sms",
      recipient: "+62812000",
      subject: null,
      body: "Kirim OTP",
    });
    expect(parseQrContent("mailto:a@contoh.id?subject=Halo%20Pak&body=Isi")).toMatchObject({
      channel: "email",
      recipient: "a@contoh.id",
      subject: "Halo Pak",
      body: "Isi",
    });
    expect(parseQrContent("MATMSG:TO:b@contoh.id;SUB:Tes;BODY:Isi;;")).toMatchObject({
      recipient: "b@contoh.id",
      subject: "Tes",
    });
  });

  it("reads phone numbers, contacts and locations", () => {
    expect(parseQrContent("tel:+62 812-000")).toEqual({ kind: "phone", number: "+62 812-000" });
    expect(
      parseQrContent("BEGIN:VCARD\r\nFN:Budi\r\nTEL;TYPE=CELL:0812\r\nURL:https://contoh.id\r\nEND:VCARD"),
    ).toMatchObject({ kind: "contact", name: "Budi", phones: ["0812"], links: ["https://contoh.id"] });
    expect(parseQrContent("MECARD:N:Sari;TEL:0813;;")).toMatchObject({ name: "Sari", phones: ["0813"] });
    expect(parseQrContent("geo:-6.2,106.8")).toEqual({ kind: "location", latitude: -6.2, longitude: 106.8 });
  });

  it("marks script schemes as executable and other schemes as app links", () => {
    expect(parseQrContent("JavaScript:alert(document.cookie)")).toMatchObject({ kind: "app", executable: true });
    expect(parseQrContent("intent://scan/#Intent;end")).toMatchObject({ kind: "app", executable: false });
    expect(parseQrContent("Catatan:rapat")).toMatchObject({ kind: "text" });
  });
});
