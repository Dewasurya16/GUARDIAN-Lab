import { describe, expect, it } from "vitest";
import { parseQrContent } from "@/features/qr-phishing/parse-qr-content";

const tlv = (tag: string, value: string) => `${tag}${String(value.length).padStart(2, "0")}${value}`;
const QRIS = [
  tlv("00", "01"),
  tlv("01", "11"),
  tlv("52", "5812"),
  tlv("53", "360"),
  tlv("58", "ID"),
  tlv("59", "WARUNG BU SARI"),
  tlv("60", "BANDUNG"),
  tlv("63", "ABCD"),
].join("");

describe("parseQrContent", () => {
  it("recognises web links, including bare domains with a path", () => {
    expect(parseQrContent(" https://example.com/a?b=1 ")).toEqual({
      kind: "url",
      url: "https://example.com/a?b=1",
    });
    expect(parseQrContent("bit.ly/abc123")).toEqual({ kind: "url", url: "https://bit.ly/abc123" });
    expect(parseQrContent("www.example.com")).toEqual({ kind: "url", url: "https://www.example.com" });
  });

  it("never treats non-web schemes or plain text as a link", () => {
    for (const raw of ["halo dunia", "laporan.pdf", "Catatan: rapat jam 9"]) {
      expect(parseQrContent(raw)).toEqual({ kind: "text", text: raw });
    }
    for (const raw of ["javascript:alert(1)", "data:text/html,x", "tel:+62812", "intent://scan/#Intent;end"]) {
      expect(parseQrContent(raw).kind).not.toBe("url");
    }
  });

  it("treats links longer than the checker accepts as text", () => {
    expect(parseQrContent(`https://example.com/${"a".repeat(2048)}`).kind).toBe("text");
  });

  it("extracts the QRIS merchant name and city", () => {
    expect(parseQrContent(QRIS)).toEqual({
      kind: "qris",
      merchantName: "WARUNG BU SARI",
      merchantCity: "BANDUNG",
      isStatic: true,
      amount: null,
      nmid: null,
      providers: [],
      checksumValid: false,
    });
  });

  it("falls back to text for a truncated QRIS payload", () => {
    expect(parseQrContent(QRIS.slice(0, 30)).kind).toBe("text");
  });

  it("reads the Wi-Fi network name without exposing the password", () => {
    const parsed = parseQrContent("WIFI:T:WPA;S:Kantor\\;Tamu;P:rahasia123;;");
    expect(parsed).toEqual({ kind: "wifi", ssid: "Kantor;Tamu", security: "WPA" });
    expect(JSON.stringify(parsed)).not.toContain("rahasia123");
  });
});
