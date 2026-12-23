import {
  correlationIdEndpoints,
  endpoints,
  errorResponseSchema,
  type EndpointName,
  type GgLeapRequest,
  type GgLeapResponse,
} from "../../src/server/ggleap/schemas";
import { createFakeGgleap, type FakeGgleapOptions } from "./handler";

/** 12:00 in Bethlehem on a winter Wednesday. The clock stands still unless a test moves it. */
export const NOON = "2026-12-23T10:00:00Z";

type SendOptions = { jwt?: string | null; correlationId?: string | null };

function toRequest(name: EndpointName, input: object, headers: Headers): Request {
  const url = new URL(`http://fake.test/${name}`);
  const { method } = endpoints[name];
  if (method !== "POST") {
    for (const [key, value] of Object.entries(input)) {
      for (const item of [value].flat()) url.searchParams.append(key, String(item));
    }
    return new Request(url, { method, headers });
  }
  headers.set("content-type", "application/json");
  return new Request(url, { method: "POST", headers, body: JSON.stringify(input) });
}

/** A fake with a stopped clock, signed in, whose answers all pass through the shared schemas. */
export async function startFake(options: FakeGgleapOptions = {}) {
  const fake = createFakeGgleap({ now: NOON, ...options });
  let jwt = "";

  function send<N extends EndpointName>(
    name: N,
    input: GgLeapRequest<N>,
    { jwt: other, correlationId }: SendOptions = {},
  ): Promise<Response> {
    const headers = new Headers();
    const token = other === undefined ? jwt : other;
    if (token !== null) headers.set("authorization", `Bearer ${token}`);
    if (correlationIdEndpoints.some((item) => item === name) && correlationId !== null) {
      headers.set("x-correlation-id", correlationId ?? crypto.randomUUID());
    }
    return fake.fetch(toRequest(name, input as object, headers));
  }

  /** Sends, expects success, and parses the answer. */
  async function call<N extends EndpointName>(
    name: N,
    input: GgLeapRequest<N>,
    options?: SendOptions,
  ): Promise<GgLeapResponse<N>> {
    const response = await send(name, input, options);
    if (!response.ok) throw new Error(`${name}: ${response.status} ${await response.text()}`);
    const body: unknown = response.status === 204 ? undefined : await response.json();
    return endpoints[name].response.parse(body) as GgLeapResponse<N>;
  }

  async function signIn(): Promise<string> {
    const answer = await call("authorization/public-api/auth", { AuthToken: "a-token" });
    jwt = answer.Jwt;
    return jwt;
  }

  function control(path: string, body: unknown = {}): Promise<Response> {
    return fake.fetch(
      new Request(`http://fake.test/__control/${path}`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  }

  await signIn();
  return { fake, send, call, signIn, control };
}

export async function errorOf(response: Response) {
  return errorResponseSchema.parse(await response.json());
}
