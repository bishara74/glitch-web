import type { Result } from "@/lib/result";
import {
  correlationIdEndpoints,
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
  /** `validation`: the fields ggLeap named. */
  fields?: string[];
};

export type GgleapResult<T> = Result<T, GgleapError>;

export const refuse = (
  kind: GgleapErrorKind,
  message: string,
  more: Omit<GgleapError, "kind" | "message"> = {},
): Result<never, GgleapError> => ({ ok: false, error: { kind, message, ...more } });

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
  kind: "read" | "write",
  status: number,
  rawBody: unknown,
): GgleapError {
  const parsed = errorResponseSchema.safeParse(rawBody);
  const body = parsed.success ? parsed.data : {};
  const errorKind = kindOf(status, body);
  // A 409 here may mean "I have seen this X-Correlation-Id", so the first try may have worked.
  const mayBeRepeat = status === 409 && correlationIdEndpoints.some((name) => name === endpoint);
  const unclear = errorKind === "server" || errorKind === "timeout" || mayBeRepeat;
  const fields = body.ValidationFailures?.map((failure) => failure.PropertyName);
  return {
    kind: errorKind,
    message: `ggLeap answered ${status}`,
    status,
    ...(kind === "write" && unclear && { outcome: "unknown" }),
    ...(fields?.length && { fields }),
  };
}
