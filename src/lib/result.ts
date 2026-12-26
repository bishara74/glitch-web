/** What a server action returns. Actions never throw to the browser. */
export type Result<T, E> = { ok: true; data: T } | { ok: false; error: E };

/** Each code has a message in `messages/`. Add a code here when an action needs one. */
export type AppErrorCode =
  | "sign_in_unavailable"
  | "sign_in_embedded"
  | "phone_invalid"
  | "email_invalid"
  | "captcha_required"
  | "phone_already_verified"
  | "code_invalid"
  | "code_rate_limited"
  | "code_provider_limited"
  | "code_verify_limited";

export type AppError = { code: AppErrorCode };

export const ok = <T>(data: T): Result<T, never> => ({ ok: true, data });

export const fail = (code: AppErrorCode): Result<never, AppError> => ({
  ok: false,
  error: { code },
});
