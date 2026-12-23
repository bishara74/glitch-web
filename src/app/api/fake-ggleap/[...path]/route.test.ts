// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../../../../../tests/e2e/test-env";

const auth = () =>
  new Request("http://localhost:3000/api/fake-ggleap/authorization/public-api/auth", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ AuthToken: "a-token" }),
  });

beforeEach(() => {
  vi.resetModules();
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
});
afterEach(() => vi.unstubAllEnvs());

describe("/api/fake-ggleap", () => {
  it.each([undefined, "0"])("answers 404 when FAKE_GGLEAP is %s", async (flag) => {
    vi.stubEnv("FAKE_GGLEAP", flag);
    const { GET, POST } = await import("./route");
    expect((await POST(auth())).status).toBe(404);
    const control = new Request("http://localhost:3000/api/fake-ggleap/__control/reset");
    expect((await GET(control)).status).toBe(404);
  });

  it("answers 404 to every method when the flag is off", async () => {
    const route = await import("./route");
    const url = "http://localhost:3000/api/fake-ggleap/machines/get-all";
    for (const [method, handle] of Object.entries(route)) {
      expect((await handle(new Request(url, { method }))).status).toBe(404);
    }
    expect(Object.keys(route)).toHaveLength(7);
  });

  it("serves the fake when FAKE_GGLEAP is 1", async () => {
    vi.stubEnv("FAKE_GGLEAP", "1");
    const { GET, POST } = await import("./route");
    const { Jwt } = (await (await POST(auth())).json()) as { Jwt: string };
    const machines = await GET(
      new Request("http://localhost:3000/api/fake-ggleap/machines/get-all", {
        headers: { authorization: `Bearer ${Jwt}` },
      }),
    );
    expect(((await machines.json()) as { Machines: unknown[] }).Machines).toHaveLength(34);
  });
});
