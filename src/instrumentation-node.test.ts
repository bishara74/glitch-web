import { afterEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../tests/e2e/test-env";

async function start(env: Record<string, string>) {
  vi.resetModules();
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { stopUnlessEnvIsRight } = await import("./instrumentation-node");
  stopUnlessEnvIsRight();
  return { exit, log };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// `next start` only logs an error thrown at start and keeps running, so we end the process.
describe("stopUnlessEnvIsRight", () => {
  it("ends the process with an error code and names the variable", async () => {
    const { exit, log } = await start({ ...testEnv, JOB_SECRET: "" });
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(log.mock.calls.flat().join("\n")).toContain("JOB_SECRET is missing");
  });

  it("lets the server start when everything is right", async () => {
    const { exit, log } = await start({ ...testEnv });
    expect(exit).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
});
