import type { GgleapDeps } from "./deps";
import { refuse, type GgleapResult } from "./errors";
import { report } from "./log";
import { redactText } from "./redact";
import {
  correlationIdEndpoints,
  endpoints,
  type CorrelationIdEndpoint,
  type EndpointName,
  type GgLeapRequest,
  type GgLeapResponse,
} from "./schemas";
import { createSend } from "./send";
import type { Priority } from "./store";
import { createGetToken } from "./token";

/** What a caller may call. Signing in is the client's own business. */
export type CallableEndpoint = Exclude<EndpointName, "authorization/public-api/auth">;

export type CallOptions<N extends CallableEndpoint> = {
  /** `interactive` when a person is waiting, `background` for the jobs. */
  priority: Priority;
  /** Fixed for each endpoint, so that a write can never be repeated as if it were a read. */
  kind: (typeof endpoints)[N]["kind"];
} & (N extends CorrelationIdEndpoint
  ? {
      /** One per submitted form. Use it again only for the same form. */
      correlationId: string;
    }
  : { correlationId?: never });

export type Call = <N extends CallableEndpoint>(
  endpoint: N,
  input: GgLeapRequest<N>,
  options: CallOptions<N>,
) => Promise<GgleapResult<GgLeapResponse<N>>>;

/** What a header can carry. */
const usableId = /^[\x21-\x7e]{1,128}$/;

const TIMEOUTS: Record<Priority, number> = { interactive: 8000, background: 15_000 };
/** The waits before a read is tried again, each up to a quarter shorter or longer. */
const RETRY_WAITS = [500, 1500, 4000];

/**
 * The one way to ggLeap. It never throws and never repeats a write, except after a 401: ggLeap
 * refused that one before doing anything.
 */
export function createCall(deps: GgleapDeps): Call {
  const send = createSend(deps);
  const getToken = createGetToken(deps, send);

  async function run<N extends CallableEndpoint>(
    endpoint: N,
    input: GgLeapRequest<N>,
    { priority, correlationId }: CallOptions<N>,
  ): Promise<GgleapResult<GgLeapResponse<N>>> {
    const checked = endpoints[endpoint].request.safeParse(input);
    if (!checked.success) {
      const fields = checked.error.issues.map((issue) => issue.path.join("."));
      return refuse("validation", "Not sent: the request does not fit its schema", { fields });
    }

    // Checked here too: a caller can get past the types, and without an id a top-up is not safe.
    const needsId = correlationIdEndpoints.some((name) => name === endpoint);
    if (correlationId === undefined ? needsId : !usableId.test(correlationId)) {
      const fields = ["correlationId"];
      return refuse("validation", "Not sent: the correlation id is missing or cannot be a header", {
        fields,
      });
    }

    const { kind } = endpoints[endpoint];
    let token = await getToken(priority);
    const waits = kind === "read" ? [...RETRY_WAITS] : [];
    let renewed = false;
    for (;;) {
      if (!token.ok) return token;
      const options = { priority, correlationId, timeoutMs: TIMEOUTS[priority] };
      const answer = await send(endpoint, input, { ...options, jwt: token.data });
      if (answer.ok) return answer;

      const { kind: problem, status, outcome } = answer.error;
      if (status === 401 && !renewed && !outcome) {
        renewed = true;
        token = await getToken(priority, token.data);
        continue;
      }
      // The device may be taken by our own first try, if that 401 came after all.
      if (renewed && kind === "write" && status === 409) {
        return { ok: false, error: { ...answer.error, outcome: "unknown" } };
      }
      // A timeout is not tried again: whoever is waiting has already waited 8 seconds.
      const wait = problem === "network" || problem === "server" ? waits.shift() : undefined;
      if (wait === undefined) return answer;
      await deps.sleep(wait * (0.75 + deps.random() / 2));
    }
  }

  return async function call(endpoint, input, options) {
    try {
      return await run(endpoint, input, options);
    } catch (cause) {
      // Only the shared state in our own database throws, and always when nothing
      // was sent, or ggLeap answered 401. `send` keeps everything after that to itself.
      const detail = () => redactText(String(cause));
      report(deps.log, () => ({ event: "ggleap_state_unavailable", endpoint, detail: detail() }));
      return refuse("server", "Not sent: the shared ggLeap state is out of reach");
    }
  };
}
