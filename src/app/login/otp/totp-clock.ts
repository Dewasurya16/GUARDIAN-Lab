export const TOTP_PERIOD_SECONDS = 30;

/** Authenticator apps switch codes on the 30-second boundaries of Unix time, so the browser clock can show when. */
export function totpSecondsLeft(nowMs: number): number {
  return TOTP_PERIOD_SECONDS - (Math.floor(nowMs / 1000) % TOTP_PERIOD_SECONDS);
}
