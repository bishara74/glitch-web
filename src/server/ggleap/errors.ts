import type { Result } from "@/lib/result";
import { redactText } from "./redact";
import {
  correlationIdEndpoints,
  endpoints,
  errorResponseSchema,
  type EndpointName,
  type GgLeapErrorResponse,
} from "./schemas";

export const ggleapErrorKinds = [
  "auth",
  "rate_limited",
  "quota_exhausted",
  "conflict",
  "validation",
  "not_found",
  "server",
  "timeout",
  "network",
] as const;
export type GgleapErrorKind = (typeof ggleapErrorKinds)[number];

export type GgleapError = {
  kind: GgleapErrorKind;
  /**
   * Only on a write that may have been carried out. Check in ggLeap before anything else, and
   * never just send it again. Without it, nothing changed at ggLeap.
   */
  outcome?: "unknown";
  /** For logs and staff, never for customers. */
  message: string;
  /** The HTTP status, when ggLeap answered. */
  status?: number;
  /** `rate_limited` and `quota_exhausted`: when it is worth trying again. */
  retryAt?: Date;
  /** `validation`: the fields ggLeap named, or its reasons. Private values are hidden. */
  fields?: string[];
};

export type GgleapResult<T> = Result<T, GgleapError> & {
  /** How many entries of a list could not be read and are missing from `data`. See salvage.ts. */
  leftOut?: number;
};

export const refuse = (
  kind: GgleapErrorKind,
  message: string,
  more: Omit<GgleapError, "kind" | "message"> = {},
): Result<never, GgleapError> => ({ ok: false, error: { kind, message, ...more } });

/** The caller aborted before this call went out. */
export const stoppedEarly = () => refuse("timeout", "Not sent: the caller stopped");

/** GUESS (S2): ggLeap says which of the two limits was hit only in words. */
const soundsDaily = ({ ErrorCode, Message }: GgLeapErrorResponse) =>
  /quota|daily|per day/i.test(`${ErrorCode ?? ""} ${Message ?? ""}`);

function kindOf(status: number, body: GgLeapErrorResponse): GgleapErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not_found";
  if (status === 408) return "timeout";
  if (status === 409) return "conflict";
  if (status === 429) return soundsDaily(body) ? "quota_exhausted" : "rate_limited";
  if (status >= 400 && status < 500) return "validation";
  return "server";
}

/** Turns an answer that is not a 2xx into an error. */
export function errorFromAnswer(
  endpoint: EndpointName,
  status: number,
  rawBody: unknown,
  hide: readonly string[] = [],
): GgleapError {
  const parsed = errorResponseSchema.safeParse(rawBody);
  const body = parsed.success ? parsed.data : {};
  const errorKind = kindOf(status, body);
  // A 409 here may mean "I have seen this X-Correlation-Id", so the first try may have worked.
  const mayBeRepeat = status === 409 && correlationIdEndpoints.some((name) => name === endpoint);
  const unclear = errorKind === "server" || errorKind === "timeout" || mayBeRepeat;
  const { kind } = endpoints[endpoint];
  const names = body.ValidationFailures?.map((failure) => failure.PropertyName);
  const fields = names?.slice(0, 10).map((name) => redactText(name, hide));
  return {
    kind: errorKind,
    message: `ggLeap answered ${status}`,
    status,
    ...(kind === "write" && unclear && { outcome: "unknown" }),
    ...(fields?.length && { fields }),
  };
}

/**
 * An answer of `users/user-details`. Seen at the real ggLeap: an unknown Username is a 400, not a
 * 404. GUESS (S9): nobody has seen what an unknown Uuid gets, so a 400 there stays `validation`.
 */
export function unknownUsername<T>(
  { Username, Uuid }: { Username?: string; Uuid?: string },
  answer: GgleapResult<T>,
): GgleapResult<T> {
  if (answer.ok || answer.error.status !== 400 || !Username || Uuid) return answer;
  return { ok: false, error: { ...answer.error, kind: "not_found" } };
}

/** Our own limiter said no, so nothing was sent. ggLeap's own 429 has a status. */
export const refusedByUs = ({ kind, status }: GgleapError) =>
  (kind === "rate_limited" || kind === "quota_exhausted") && status === undefined;
