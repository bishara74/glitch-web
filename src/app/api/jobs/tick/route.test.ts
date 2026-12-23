// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../../../../../tests/e2e/test-env";
import * as route from "./route";

const { runTick } = vi.hoisted(() => ({ runTick: vi.fn() }));
vi.mock("@/server/jobs/tick", () => ({ runTick }));

beforeEach(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  runTick.mockReset().mockResolvedValue({ status: "done", jobs: [] });
});
afterEach(() => vi.unstubAllEnvs());

const post = (authorization?: string) =>
  route.POST(
    new Request("http://localhost/api/jobs/tick", {
      method: "POST",
      headers: authorization === undefined ? {} : { authorization },
    }),
  );

describe("without the right secret", () => {
  const secret = testEnv.JOB_SECRET;
  it.each([
    ["nothing", undefined],
    ["an empty header", ""],
    ["no value", "Bearer "],
    ["another secret", "Bearer wrong"],
    ["one of the same length", `Bearer ${"x".repeat(secret.length)}`],
    ["its beginning", `Bearer ${secret.slice(0, -1)}`],
    ["more than it", `Bearer ${secret}x`],
    ["the secret alone", secret],
    ["another scheme", `Basic ${secret}`],
  ])("%s gets an empty 401 and runs nothing", async (_what, header) => {
    const response = await post(header);
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(runTick).not.toHaveBeenCalled();
  });
});

describe("with the secret", () => {
  it.each([
    ["done", 200],
    ["busy", 200],
    ["unavailable", 503],
    ["not_recorded", 503],
  ])("answers a tick that is %s with %i, never cached", async (status, code) => {
    runTick.mockResolvedValue({ status, jobs: [] });
    const response = await post(`Bearer ${testEnv.JOB_SECRET}`);
    expect(response.status).toBe(code);
    expect(await response.json()).toEqual({ status, jobs: [] });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(runTick).toHaveBeenCalledOnce();
  });

  it("has the runner hide our secrets", async () => {
    await post(`Bearer ${testEnv.JOB_SECRET}`);
    expect(runTick).toHaveBeenCalledWith(
      expect.objectContaining({
        secrets: [testEnv.JOB_SECRET, testEnv.SUPABASE_SECRET_KEY, testEnv.GGLEAP_AUTH_TOKEN],
      }),
    );
  });
});

it("takes POST only", () => {
  expect(Object.keys(route).sort()).toEqual(["POST", "maxDuration"]);
});
