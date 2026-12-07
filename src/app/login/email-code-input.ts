export const CODE_LENGTH = 6;

/** Separators are removed before capping, so a pasted "123 456" keeps all six digits. */
export function sanitizeCodeInput(raw: string): string {
  return raw.replace(/[^0-9]/g, "").slice(0, CODE_LENGTH);
}

export function formatCooldown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}
