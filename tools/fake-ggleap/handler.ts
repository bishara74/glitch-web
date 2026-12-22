import {
  correlationIdEndpoints,
  endpoints,
  type EndpointName,
} from "../../src/server/ggleap/schemas";
import { Clock } from "./clock";
import { runControl } from "./control";
import { bookingEndpoints } from "./endpoints/bookings";
import { customerEndpoints } from "./endpoints/customers";
import { define, type Runner } from "./endpoints/define";
import { deviceEndpoints } from "./endpoints/devices";
import { moneyEndpoints } from "./endpoints/money";
import { ApiError, DroppedResponseError, invalid, notFound } from "./errors";
import { Faults } from "./faults";
import { isAuthorized, issueJwt } from "./jwt";
import { Limiter } from "./limiter";
import { newState } from "./state";

export { DroppedResponseError };

export type FakeGgleapOptions = {
  /** Starts the clock here, standing still. Without it the fake follows the real time. */
  now?: string;
  /** The only AuthToken to accept. Without it any text works. */
  authToken?: string;
  /** How latency waits. Tests pass one that does not. */
  sleep?: (ms: number) => Promise<void>;
};

export type FakeGgleap = {
  /** Rejects with `DroppedResponseError` when the answer must get lost. */
  fetch(request: Request): Promise<Response>;
  reset(): void;
};

const CONTROL = "__control/";
const AUTH = "authorization/public-api/auth";
const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Repeated and `[]` parameters become lists, the rest single values. */
function readQuery(url: URL): Record<string, unknown> {
  const names = [...new Set(url.searchParams.keys())];
  return Object.fromEntries(
    names.map((name) => {
      const values = url.searchParams.getAll(name);
      return [name, name.endsWith("[]") || values.length > 1 ? values : values[0]];
    }),
  );
}

function readJson(text: string): unknown {
  try {
    return text === "" ? {} : JSON.parse(text);
  } catch {
    throw invalid("", "The body is not JSON");
  }
}

function findEndpoint(path: string, method: string): EndpointName {
  if (!Object.hasOwn(endpoints, path)) throw notFound(`The endpoint /${path}`);
  const name = path as EndpointName;
  if (endpoints[name].method !== method) {
    throw new ApiError(405, "MethodNotAllowed", `Use ${endpoints[name].method}`);
  }
  return name;
}

/** A pretend ggLeap center, held in memory. See README.md. */
export function createFakeGgleap(options: FakeGgleapOptions = {}): FakeGgleap {
  const { authToken, sleep = realSleep } = options;
  const clock = new Clock(options.now);
  const fresh = () => {
    clock.reset();
    return { state: newState(clock.now()), limiter: new Limiter(), faults: new Faults() };
  };
  let center = fresh();
  const reset = () => {
    center = fresh();
  };

  const runners: Record<EndpointName, Runner> = {
    ...define(AUTH, ({ AuthToken }, { now }) => {
      if (authToken !== undefined && AuthToken !== authToken) {
        throw new ApiError(401, "Unauthorized", "The AuthToken is not valid");
      }
      return { Jwt: issueJwt(now) };
    }),
    ...deviceEndpoints,
    ...bookingEndpoints,
    ...customerEndpoints,
    ...moneyEndpoints,
  };

  /** Runs the endpoint once per X-Correlation-Id, where the spec asks for that header. */
  function runOnce(name: EndpointName, input: unknown, correlationId: string | null): unknown {
    const { state } = center;
    const run = () => runners[name](input, { state, now: clock.now() });
    if (!correlationIdEndpoints.includes(name)) return run();
    // GUESS (S9, S10): without the header the call is refused, and a repeat gets the first answer.
    if (!correlationId)
      throw invalid("X-Correlation-Id", "The X-Correlation-Id header is required");
    const key = `${name} ${correlationId}`;
    if (!state.answered.has(key)) state.answered.set(key, run());
    return state.answered.get(key);
  }

  async function callApi(path: string, url: URL, request: Request): Promise<Response> {
    const name = findEndpoint(path, request.method);
    const text = request.method === "POST" ? await request.text() : "";

    // From here to the answer nothing waits, so two calls cannot mix.
    const { limiter, faults } = center;
    const now = clock.now();
    if (name !== AUTH && !isAuthorized(request.headers.get("authorization"), now)) {
      throw new ApiError(401, "Unauthorized", "The JWT is missing, wrong or expired");
    }
    limiter.take(now, name === AUTH);
    faults.failIfTold(name);
    const dropped = faults.takeDrop(name);
    const latency = faults.takeLatency(name);

    let response: Response;
    try {
      const input = request.method === "POST" ? readJson(text) : readQuery(url);
      const answer = runOnce(name, input, request.headers.get("x-correlation-id"));
      response = answer === undefined ? new Response(null, { status: 204 }) : Response.json(answer);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      response = error.toResponse();
    }
    // The write has landed by now, as when a real answer comes too late.
    if (latency > 0) await sleep(latency);
    if (dropped) throw new DroppedResponseError();
    return response;
  }

  async function callControl(name: string, request: Request): Promise<Response> {
    if (request.method !== "POST") throw new ApiError(405, "MethodNotAllowed", "Use POST");
    const body = readJson(await request.text());
    return Response.json(runControl(name, body, { ...center, clock, reset }));
  }

  return {
    reset,
    async fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname.replace(/^\/+/, "");
      try {
        return path.startsWith(CONTROL)
          ? await callControl(path.slice(CONTROL.length), request)
          : await callApi(path, url, request);
      } catch (error) {
        if (error instanceof ApiError) return error.toResponse();
        throw error;
      }
    },
  };
}
