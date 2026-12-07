/** Error code both /api/admin and /api/auth/mfa routes answer when the last authenticator code is too old. */
export const STEP_UP_REQUIRED = "MFA_STEP_UP_REQUIRED";

function hasStepUpCode(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const error = (body as { error?: unknown }).error;
  return Boolean(error && typeof error === "object" && (error as { code?: unknown }).code === STEP_UP_REQUIRED);
}

/** Reads a clone, so the caller can still read the body afterwards. */
export async function responseNeedsStepUp(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  try {
    return hasStepUpCode(await response.clone().json());
  } catch {
    return false;
  }
}

export function apiResultNeedsStepUp(result: { status: number; body: unknown }): boolean {
  return result.status === 403 && hasStepUpCode(result.body);
}

/**
 * Runs a sensitive request; if the server asks for a fresh authenticator code, asks the person for one and
 * repeats the request once. Cancelling returns the server's original refusal, so the caller shows its message.
 */
export async function runWithStepUp<T>(
  action: () => Promise<T>,
  needsStepUp: (result: T) => boolean | Promise<boolean>,
  requestCode: () => Promise<boolean>,
): Promise<T> {
  const first = await action();
  if (!(await needsStepUp(first))) return first;
  if (!(await requestCode())) return first;
  return action();
}
