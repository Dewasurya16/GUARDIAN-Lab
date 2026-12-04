/**
 * The scan target itself could not be reached (typo, dead DNS, refused connection).
 * Messages are authored by us and safe to show to the analyst.
 */
export class TargetUnreachableError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "TargetUnreachableError";
  }
}
