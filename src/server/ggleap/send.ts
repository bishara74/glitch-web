import { z } from "zod";
import { ok } from "@/lib/result";
import type { GgleapDeps } from "./deps";
import { errorFromAnswer, refuse, type GgleapError, type GgleapResult } from "./errors";
import { redact, secretsIn } from "./redact";
import { endpoints, type EndpointName, type GgLeapRequest, type GgLeapResponse } from "./schemas";
import type { Priority } from "./store";

export type SendOptions = {
  priority: Priority;
  kind: "read" | "write";
  timeoutMs: number;
  jwt?: string;
  correlationId?: string;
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

  if (endpoints[endpoint].method === "GET") {
    for (const [name, value] of Object.entries(input) as [string, unknown][]) {
      for (const item of [value].flat()) {
        if (item !== undefined) url.searchParams.append(name, String(item));
      }
    }
    return new Request(url, init);
  }
  headers.set("content-type", "application/json");
  return new Request(url, { ...init, method: "POST", body: JSON.stringify(input) });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Sends one request, once. It counts the call first, and turns whatever happens into a result. */
export function createSend(deps: GgleapDeps): Send {
  const { store, log } = deps;

  /** After a 429 every copy of the server stops calling for a while. */
  async function pause(endpoint: EndpointName, error: GgleapError): Promise<GgleapError> {
    if (error.kind !== "rate_limited" && error.kind !== "quota_exhausted") return error;
    try {
      return { ...error, retryAt: await store.pause(error.kind) };
    } catch (cause) {
      log({ event: "ggleap_state_unavailable", endpoint, detail: redact(String(cause)) });
      return error;
    }
  }

  return async function send<N extends EndpointName>(
    endpoint: N,
    input: GgLeapRequest<N>,
    options: SendOptions,
  ): Promise<GgleapResult<GgLeapResponse<N>>> {
    const { kind, priority, timeoutMs } = options;
    const unclear = kind === "write" ? ({ outcome: "unknown" } as const) : {};
    const secrets = [deps.authToken, options.jwt ?? "", ...secretsIn(input)];

    const slot = await store.takeCall(endpoint, priority);
    if (slot.verdict !== "ok") {
      return refuse(slot.verdict, "Not sent: our own limiter is full", { retryAt: slot.retry_at });
    }

    const abort = new AbortController();
    const stopTimer = deps.startTimer(timeoutMs, () => abort.abort());
    let status: number;
    let text: string;
    try {
      const request = toRequest(deps.baseUrl, endpoint, input as object, options, abort.signal);
      const response = await deps.fetch(request);
      status = response.status;
      text = await response.text();
    } catch (cause) {
      const failure = abort.signal.aborted ? "timeout" : "network";
      const detail = { failure, priority, cause: redact(String(cause), secrets) };
      log({ event: "ggleap_call_failed", endpoint, detail });
      return refuse(failure, `No answer from ggLeap (${failure})`, unclear);
    } finally {
      stopTimer();
    }

    const body = parseJson(text);
    if (status < 200 || status > 299) {
      const error = await pause(endpoint, errorFromAnswer(endpoint, kind, status, body));
      const detail = { status, priority, body: redact(body, secrets) };
      log({ event: "ggleap_call_failed", endpoint, detail });
      return { ok: false, error };
    }

    // Where the spec promises no content, a 2xx is the whole answer, whatever comes with it.
    const schema: z.ZodType = endpoints[endpoint].response;
    const parsed = schema.safeParse(schema instanceof z.ZodUndefined ? undefined : body);
    if (!parsed.success) {
      const problems = parsed.error.issues
        .slice(0, 10)
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`);
      const detail = redact({ status, problems, body }, secrets);
      log({ event: "ggleap_answer_unreadable", endpoint, detail });
      return refuse("server", "ggLeap's answer does not fit its schema", { status, ...unclear });
    }
    return ok(parsed.data as GgLeapResponse<N>);
  };
}
