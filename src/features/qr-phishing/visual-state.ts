import type { QrContent } from "@/features/qr-phishing/parse-qr-content";
import type { IocVerdict } from "@/lib/schemas/security";

export type QrVisualState = "idle" | "reading" | "decoded" | "checking" | IocVerdict;

export function deriveQrVisualState(input: {
  reading: boolean;
  cameraActive: boolean;
  checking: boolean;
  content: QrContent | null;
  verdict: IocVerdict | null;
}): QrVisualState {
  if (input.checking) return "checking";
  if (input.reading || input.cameraActive) return "reading";
  if (input.verdict) return input.verdict;
  if (!input.content) return "idle";
  // Dangers that are visible from the payload alone, before any server check.
  if (input.content.kind === "app" && input.content.executable) return "malicious";
  if (input.content.kind === "qris" && !input.content.checksumValid) return "suspicious";
  return "decoded";
}

export const MATRIX_SIZE = 21;
const FINDER = 7;

export function isFinderCell(row: number, col: number): boolean {
  const near = (value: number) => value < FINDER;
  const far = (value: number) => value >= MATRIX_SIZE - FINDER;
  return (near(row) && near(col)) || (near(row) && far(col)) || (far(row) && near(col));
}

/** The three nested squares every QR code carries. */
function finderFilled(row: number, col: number): boolean {
  const r = row % (MATRIX_SIZE - FINDER);
  const c = col % (MATRIX_SIZE - FINDER);
  const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
  return ring !== 2;
}

/**
 * A decorative QR-like pattern that is stable for the same payload. It is an
 * illustration for the 3D scene and cannot be scanned.
 */
export function buildQrMatrix(seed: string): boolean[] {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  }
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 16) / 65536;
  };
  return Array.from({ length: MATRIX_SIZE * MATRIX_SIZE }, (_, index) => {
    const row = Math.floor(index / MATRIX_SIZE);
    const col = index % MATRIX_SIZE;
    const bit = random() > 0.52;
    return isFinderCell(row, col) ? finderFilled(row, col) : bit;
  });
}
