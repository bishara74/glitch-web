import type { Call, CallableEndpoint, CallOptions } from "../../src/server/ggleap/client";
import {
  refusedByUs,
  unknownUsername,
  type GgleapError,
  type GgleapResult,
} from "../../src/server/ggleap/errors";
import {
  endpoints,
  type EndpointName,
  type GgLeapRequest,
  type GgLeapResponse,
} from "../../src/server/ggleap/schemas";
import { isKnownField } from "../../src/server/ggleap/field-names";
import type { Gate } from "./gate";
import { SpikeStop } from "./target";
import { plainWords } from "./words";

type OfKind<K extends "read" | "write"> = {
  [N in CallableEndpoint]: (typeof endpoints)[N]["kind"] extends K ? N : never;
}[CallableEndpoint];

export type Calls = {
  read: <N extends OfKind<"read">>(
    endpoint: N,
    input: GgLeapRequest<N>,
  ) => Promise<GgleapResult<GgLeapResponse<N>>>;
  write: <N extends OfKind<"write">>(
    endpoint: N,
    input: GgLeapRequest<N>,
    correlationId?: string,
  ) => Promise<GgleapResult<GgLeapResponse<N>>>;
};

/** A field as we know it, or only its plain words. */
const fieldName = (path: string): string =>
  path.split(".").every((part) => /^\d+$/.test(part) || isKnownField(part))
    ? path
    : plainWords(path);

/** What went wrong, for a person. */
export function explain(error: GgleapError): string {
  if (error.kind === "auth") {
    return "ggLeap refused the token (GGLEAP_AUTH_TOKEN in .env.local). Check it in the ggLeap admin.";
  }
  if (error.kind === "network" || error.kind === "timeout") {
    return "ggLeap did not answer. Check the internet connection and try again.";
  }
  if (error.kind === "quota_exhausted") return "The calls for today are used up. Try tomorrow.";
  if (error.kind === "rate_limited") return "Too many calls. Wait two minutes and try again.";
  return [error.message, ...(error.fields ?? []).map(fieldName)].join(". ");
}

type Options = {
  call: Call;
  gate: Gate;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  print: (text: string) => void;
  signal?: AbortSignal;
};

const LONGEST_WAIT = 11 * 60_000;

/** The client behind the gate. When the minute is full it waits, because nobody is in a hurry. */
export function createCalls({ call, gate, now, sleep, print, signal }: Options): Calls {
  async function patient<N extends CallableEndpoint>(
    endpoint: N,
    input: GgLeapRequest<N>,
    correlationId?: string,
  ): Promise<GgleapResult<GgLeapResponse<N>>> {
    const { kind } = endpoints[endpoint as EndpointName];
    const options = { priority: "interactive", kind, signal, correlationId };
    // Once for all tries: a try that our limiter stopped was never sent.
    gate.check(endpoint, input);
    for (let tries = 0; ; tries++) {
      if (signal?.aborted) throw new SpikeStop("Stopped.");
      const answer = await call(endpoint, input, options as unknown as CallOptions<N>);
      if (answer.ok) return answer;
      const { error } = answer;
      // Our own "no" came before anything was sent. A read may also be repeated after ggLeap's.
      const maySendAgain = refusedByUs(error) || (kind === "read" && error.kind === "rate_limited");
      const wait = (error.retryAt?.getTime() ?? 0) - now();
      if (!maySendAgain || tries >= 3 || wait > LONGEST_WAIT) return answer;
      print(`  (waiting ${Math.ceil(Math.max(wait, 0) / 1000)} s: at most 20 calls a minute)`);
      await sleep(Math.max(wait, 0) + 200);
    }
  }
  async function read<N extends CallableEndpoint>(endpoint: N, input: GgLeapRequest<N>) {
    const answer = await patient(endpoint, input);
    if (endpoint !== "users/user-details") return answer;
    return unknownUsername(input as GgLeapRequest<"users/user-details">, answer);
  }
  return { read, write: patient } as Calls;
}
