import { z } from "zod";
import { ok } from "@/lib/result";
import type { GgleapDeps } from "./deps";
import {
  errorFromAnswer,
  refuse,
  stoppedEarly,
  type GgleapError,
  type GgleapResult,
} from "./errors";
import { report } from "./log";
import { readText } from "./read-text";
import { describeBody, privateValues, redactText, safePath } from "./redact";
import { salvage } from "./salvage";
import { endpoints, type EndpointName, type GgLeapRequest, type GgLeapResponse } from "./schemas";
import type { Priority } from "./store";

export const SIGN_IN = "authorization/public-api/auth";

export type SendOptions = {
  priority: Priority;
  timeoutMs: number;
  jwt?: string;
  correlationId?: string;
  /** The caller's. It ends the request at once. */
  signal?: AbortSignal;
};

export type Send = <N extends EndpointName>(
  endpoint: N,
  input: GgLeapRequest<N>,
  options: SendOptions,
) => Promise<GgleapResult<GgLeapResponse<N>>>;

function toRequest(
  baseUrl: string,
  endpoint: EndpointName,
  input: object,
  { jwt, correlationId }: SendOptions,
  signal: AbortSignal,
): Request {
  const url = new URL(`${baseUrl.replace(/\/+$/, "")}/${endpoint}`);
  const headers = new Headers({ accept: "application/json" });
  if (jwt) headers.set("authorization", `Bearer ${jwt}`);
  if (correlationId) headers.set("x-correlation-id", correlationId);
  // A redirect would carry the token somewhere else, so it is not followed.
  const init: RequestInit = { headers, signal, redirect: "manual", cache: "no-store" };

  const { method } = endpoints[endpoint];
  if (method !== "POST") {
    for (const [name, value] of Object.entries(input) as [string, unknown][]) {
      for (const item of [value].flat()) {
        if (item !== undefined) url.searchParams.append(name, String(item));
      }
    }
    return new Request(url, { ...init, method });
  }
  headers.set("content-type", "application/json");
  return new Request(url, { ...init, method: "POST", body: JSON.stringify(input) });
}

type Body = { isJson: boolean; value: unknown };

function parseJson(text: string): Body {
  if (text.trim() === "") return { isJson: true, value: undefined };
  try {
    return { isJson: true, value: JSON.parse(text) as unknown };
  } catch {
    return { isJson: false, value: text };
  }
}

/** Sends one request, once. It counts the call first. It throws only when nothing was sent. */
export function createSend(deps: GgleapDeps): Send {
  const { store } = deps;

  /** After a 429 every copy of the server stops calling for a while. */
  async function pause(endpoint: EndpointName, error: GgleapError): Promise<GgleapError> {
    if (error.kind !== "rate_limited" && error.kind !== "quota_exhausted") return error;
    try {
      return { ...error, retryAt: await store.pause(error.kind) };
    } catch (cause) {
      const detail = () => redactText(String(cause));
      report(deps.log, () => ({ event: "ggleap_state_unavailable", endpoint, detail: detail() }));
      return error;
    }
  }

  return async function send<N extends EndpointName>(
    endpoint: N,
    input: GgLeapRequest<N>,
    options: SendOptions,
  ): Promise<GgleapResult<GgLeapResponse<N>>> {
    const { priority, timeoutMs, signal } = options;
    const { kind } = endpoints[endpoint];
    const unclear = kind === "write" ? ({ outcome: "unknown" } as const) : {};
    const hide = [deps.authToken, options.jwt ?? "", ...privateValues(input)];
    /** A sign-in answer holds the token, perhaps under a name we do not know. */
    const describe = (body: unknown) =>
      endpoint === SIGN_IN ? "<sign-in answer>" : describeBody(body, hide);

    const abort = new AbortController();
    const either = signal ? AbortSignal.any([abort.signal, signal]) : abort.signal;
    const request = toRequest(deps.baseUrl, endpoint, input as object, options, either);
    const slot = await store.takeCall(endpoint, priority);
    if (slot.verdict !== "ok") {
      return refuse(slot.verdict, "Not sent: our own limiter is full", { retryAt: slot.retry_at });
    }

    if (signal?.aborted) return stoppedEarly();

    async function exchange(): Promise<GgleapResult<GgLeapResponse<N>>> {
      const stopTimer = deps.startTimer(timeoutMs, () => abort.abort());
      let status: number;
      let text: string | null;
      try {
        const response = await deps.fetch(request);
        status = response.status;
        text = await readText(response);
      } catch (cause) {
        const failure = either.aborted ? "timeout" : "network";
        report(deps.log, () => ({
          event: "ggleap_call_failed",
          endpoint,
          detail: { failure, priority, cause: redactText(String(cause), hide) },
        }));
        return refuse(failure, `No answer from ggLeap (${failure})`, unclear);
      } finally {
        stopTimer();
      }

      const body: Body = text === null ? { isJson: false, value: null } : parseJson(text);
      const size = text === null ? "too large to read" : text.length;
      if (status < 200 || status > 299) {
        const refused = errorFromAnswer(endpoint, status, body.value, hide);
        const error = await pause(endpoint, refused);
        report(deps.log, () => ({
          event: "ggleap_call_failed",
          endpoint,
          detail: { status, priority, size, body: describe(body.value) },
        }));
        return { ok: false, error: text === null ? { ...error, ...unclear } : error };
      }

      // Where the spec promises no content, any JSON will do. A web page is no answer of ggLeap's.
      const schema: z.ZodType = endpoints[endpoint].response;
      const parsed = schema.safeParse(schema instanceof z.ZodUndefined ? undefined : body.value);
      if (parsed.success && body.isJson) return ok(parsed.data as GgLeapResponse<N>);
      report(deps.log, () => ({
        event: "ggleap_answer_unreadable",
        endpoint,
        detail: {
          status,
          size,
          problems: (parsed.error?.issues ?? [])
            .slice(0, 10)
            .map((issue) => redactText(`${safePath(issue.path)}: ${issue.message}`, hide)),
          body: describe(body.value),
        },
      }));
      const rest = salvage(endpoint, schema, body.value, parsed.error?.issues ?? []);
      if (rest) return { ...ok(rest.data as GgLeapResponse<N>), leftOut: rest.leftOut };
      return refuse("server", "ggLeap's answer does not fit its schema", { status, ...unclear });
    }

    try {
      return await exchange();
    } catch {
      // The request may have gone out, so whatever broke here, never call it "not sent".
      return refuse("server", "ggLeap's answer could not be handled", unclear);
    }
  };
}
