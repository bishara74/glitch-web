import type { GgleapDeps } from "./deps";
import { refuse, type GgleapResult } from "./errors";
import { redact } from "./redact";
import {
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

/** Everything that changes something at ggLeap. */
export type WriteEndpoint =
  | "consoles/user-action"
  | "bookings/create"
  | "bookings/update"
  | "bookings/finish"
  | "bookings/delete"
  | "bookings/reassign-booked-machine"
  | "users/create"
  | "users/reset-password"
  | "users/add-balance"
  | "user-groups/apply-free-group";

export type CallOptions<N extends CallableEndpoint> = {
  /** `interactive` when a person is waiting, `background` for the jobs. */
  priority: Priority;
  /** Fixed for each endpoint, so that a write can never be repeated as if it were a read. */
  kind: N extends WriteEndpoint ? "write" : "read";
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
    { priority, kind, correlationId }: CallOptions<N>,
  ): Promise<GgleapResult<GgLeapResponse<N>>> {
    const checked = endpoints[endpoint].request.safeParse(input);
    if (!checked.success) {
      const fields = checked.error.issues.map((issue) => issue.path.join("."));
      return refuse("validation", "Not sent: the request does not fit its schema", { fields });
    }

    let token = await getToken(priority);
    const waits = kind === "read" ? [...RETRY_WAITS] : [];
    let renewed = false;
    for (;;) {
      if (!token.ok) return token;
      const options = { priority, kind, correlationId, timeoutMs: TIMEOUTS[priority] };
      const answer = await send(endpoint, input, { ...options, jwt: token.data });
      if (answer.ok) return answer;

      const { kind: problem, status } = answer.error;
      if (status === 401 && !renewed) {
        renewed = true;
        token = await getToken(priority, token.data);
        continue;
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
      // Only the shared state in our own database throws, and always before a call goes out.
      deps.log({ event: "ggleap_state_unavailable", endpoint, detail: redact(String(cause)) });
      return refuse("server", "Not sent: the shared ggLeap state is out of reach");
    }
  };
}
