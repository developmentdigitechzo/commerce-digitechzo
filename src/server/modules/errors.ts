export type DomainErrorCode =
  | "validation"
  | "not_found"
  | "forbidden"
  | "conflict"
  | "invalid_transition"
  | "unauthenticated"
  | "rate_limited"
  | "limit_reached"
  | "unavailable";

/**
 * Expected business error with a safe, user-facing message.
 * Anything that is not a DomainError is treated as an internal error and
 * never shown verbatim to users.
 */
export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
    public readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export function isDomainError(e: unknown): e is DomainError {
  return e instanceof DomainError;
}
