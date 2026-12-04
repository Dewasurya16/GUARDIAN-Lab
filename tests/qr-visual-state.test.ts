import { describe, expect, it } from "vitest";
import { buildQrMatrix, deriveQrVisualState, MATRIX_SIZE } from "@/features/qr-phishing/visual-state";

const base = { reading: false, cameraActive: false, checking: false, content: null, verdict: null };

describe("deriveQrVisualState", () => {
  it("follows the scan from idle to verdict", () => {
    expect(deriveQrVisualState(base)).toBe("idle");
    expect(deriveQrVisualState({ ...base, cameraActive: true })).toBe("reading");
    const content = { kind: "url" as const, url: "https://example.com" };
    expect(deriveQrVisualState({ ...base, content })).toBe("decoded");
    expect(deriveQrVisualState({ ...base, content, checking: true, verdict: "benign" })).toBe("checking");
    expect(deriveQrVisualState({ ...base, content, verdict: "malicious" })).toBe("malicious");
  });

  it("raises the alarm for payloads that are dangerous on their face", () => {
    expect(
      deriveQrVisualState({
        ...base,
        content: { kind: "app", scheme: "javascript", uri: "javascript:1", executable: true },
      }),
    ).toBe("malicious");
  });
});

describe("buildQrMatrix", () => {
  it("is stable per payload and differs between payloads", () => {
    expect(buildQrMatrix("a")).toEqual(buildQrMatrix("a"));
    expect(buildQrMatrix("a")).not.toEqual(buildQrMatrix("b"));
    expect(buildQrMatrix("a")).toHaveLength(MATRIX_SIZE * MATRIX_SIZE);
  });

  it("always draws the finder squares", () => {
    const matrix = buildQrMatrix("apa saja");
    const at = (row: number, col: number) => matrix[row * MATRIX_SIZE + col];
    for (const [r, c] of [[0, 0], [0, 14], [14, 0]] as const) {
      expect(at(r, c)).toBe(true);
      expect(at(r + 1, c + 1)).toBe(false);
      expect(at(r + 3, c + 3)).toBe(true);
    }
  });
});
