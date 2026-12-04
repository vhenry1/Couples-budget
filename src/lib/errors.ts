/** Errors shown to people. `code` is the raw SQL/HTTP reason, `message` is friendly copy. */
export class AppError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'AppError';
  }
}

const FRIENDLY: Record<string, string> = {
  invalid_code: "That code didn't work — ask your partner for a new one.",
  already_in_household: "You're already in a household.",
  not_member: "You don't have access to that household.",
  name_required: 'Give your household a name.',
  not_signed_in: 'Please sign in again.',
  invalid_credentials: 'Wrong email or password.',
  user_exists: 'An account with that email already exists.',
  household_full: 'That household already has two people in it.',
  already_decided: 'Your partner already sorted this one.',
  already_linked: 'That expense is already matched to another purchase.',
  teller_unavailable: "Couldn't reach your bank. Try again in a bit.",
  enrollment_belongs_elsewhere: 'That bank is already linked to another household.',
  bank_not_configured: "Bank linking isn't set up yet.",
  not_found: "That bank link wasn't found.",
};

/** Turns a Data API ({ message }) or auth error into an AppError. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const raw = (err as { message?: string; code?: string } | null)?.message ?? String(err);
  const code = Object.keys(FRIENDLY).find((k) => raw.includes(k)) ?? 'unknown';
  return new AppError(code, FRIENDLY[code] ?? 'Something went wrong. Please try again.');
}

/** Unwraps a { data, error } Data API result, throwing an AppError on failure. */
export function unwrap<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw toAppError(res.error);
  return res.data as T;
}
