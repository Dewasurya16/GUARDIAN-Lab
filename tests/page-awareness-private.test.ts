import { describe, expect, it } from "vitest";
import { PRIVATE_SELECTOR, stripPrivateText } from "@/components/assistant/page-awareness";

describe("private page areas in Dian's snapshot", () => {
  it("cuts the private text out and keeps the rest", () => {
    const text = stripPrivateText("Data Breach\nbudi@instansi.go.id kritis\nCari", ["budi@instansi.go.id kritis"]);
    expect(text).not.toContain("budi@");
    expect(text).toContain("Data Breach");
    expect(text).toContain("Cari");
  });

  it("drops the whole text when a private block cannot be cut out verbatim", () => {
    expect(stripPrivateText("Data Breach\nbudi@instansi.go.id\tkritis", ["budi@instansi.go.id kritis"])).toBe("");
  });

  it("leaves the text alone without private blocks", () => {
    expect(stripPrivateText("Halaman", [])).toBe("Halaman");
    expect(stripPrivateText("Halaman", ["  "])).toBe("Halaman");
  });

  it("names the marker attribute", () => {
    expect(PRIVATE_SELECTOR).toBe("[data-assistant-private]");
  });
});
