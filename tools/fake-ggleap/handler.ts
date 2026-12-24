import { z } from "zod";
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
import { ApiError, DroppedResponseError, invalid, notFound, unexpected } from "./errors";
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

/** GUESS (S1): ggLeap wants the content type that the spec names. */
function readBody(request: Request, text: string): unknown {
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) {
    throw new ApiError(415, "UnsupportedMediaType", "Send application/json");
  }
  return readJson(text);
}

/** A 200 that says nothing was done: a refused sign-up or password reset, or no PC to move to. */
const refusedAnswer = z.union([
  z.object({ Errors: z.array(z.string()).min(1) }),
  z.object({ Error: z.string() }),
  z
    .object({
      Bookings: z.array(z.unknown()),
      NotReassignedBookings: z.record(z.string(), z.unknown()),
    })
    .refine((moved) => Object.keys(moved.NotReassignedBookings).length === moved.Bookings.length),
]);
const reportsFailure = (answer: unknown) => refusedAnswer.safeParse(answer).success;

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

  /** Runs an endpoint. The input is checked first, whatever the X-Correlation-Id says. */
  function runEndpoint(name: EndpointName, rawInput: unknown, correlationId: string | null) {
    const { state } = center;
    const { input, run } = runners[name](rawInput);
    const runNow = () => {
      const answer = run({ state, now: clock.now() });
      return { answer, changedSomething: !reportsFailure(answer) };
    };
    const endpoint = correlationIdEndpoints.find((item) => item === name);
    if (!endpoint) return runNow();

    // GUESS (S9, S10): without the header the call is refused.
    if (!correlationId) {
      throw invalid("X-Correlation-Id", "The X-Correlation-Id header is required");
    }
    if (!state.replay[endpoint]) return runNow();

    // GUESS (S10): the same id with the same input gets the first answer, with another input a 409.
    const key = `${name} ${correlationId}`;
    const inputText = JSON.stringify(input);
    const first = state.answered.get(key);
    if (first && first.input !== inputText) {
      throw new ApiError(409, "CorrelationIdReused", "This X-Correlation-Id had another body");
    }
    if (first) return { answer: first.answer, changedSomething: false };
    const result = runNow();
    state.answered.set(key, { input: inputText, answer: result.answer });
    return result;
  }

  async function callApi(path: string, url: URL, request: Request): Promise<Response> {
    const name = findEndpoint(path, request.method);
    const text = request.method === "POST" ? await request.text() : "";

    // From here to the answer nothing waits, so two calls cannot mix.
    const { limiter, faults } = center;
    const now = clock.now();
    limiter.take(now, name === AUTH);
    if (name !== AUTH && !isAuthorized(request.headers.get("authorization"), now)) {
      throw new ApiError(401, "Unauthorized", "The JWT is missing, wrong or expired");
    }
    faults.before(name);
    const latency = faults.takeLatency(name);
    if (latency.lost) {
      await sleep(latency.ms);
      throw new DroppedResponseError();
    }

    const answerNow = (): Response => {
      const input = request.method === "POST" ? readBody(request, text) : readQuery(url);
      const correlationId = request.headers.get("x-correlation-id");
      const { answer, changedSomething } = runEndpoint(name, input, correlationId);
      faults.after(name, changedSomething);
      return answer === undefined ? new Response(null, { status: 204 }) : Response.json(answer);
    };
    try {
      return answerNow();
    } finally {
      // The write has landed by now, as when a real answer comes too late.
      if (latency.ms > 0) await sleep(latency.ms);
    }
  }

  async function callControl(name: string, request: Request): Promise<Response> {
    if (request.method !== "POST") throw new ApiError(405, "MethodNotAllowed", "Use POST");
    const body = readJson(await request.text());
    return Response.json(runControl(name, body, { ...center, clock, reset }));
  }

  return {
    reset,
    async fetch(request) {
      try {
        const url = new URL(request.url);
        const path = url.pathname.replace(/^\/+/, "");
        return path.startsWith(CONTROL)
          ? await callControl(path.slice(CONTROL.length), request)
          : await callApi(path, url, request);
      } catch (error) {
        if (error instanceof ApiError) return error.toResponse();
        if (error instanceof DroppedResponseError) throw error;
        return unexpected(error);
      }
    },
  };
}
