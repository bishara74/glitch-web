import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../tests/e2e/test-env";
import { register } from "./instrumentation";

beforeEach(() => {
  vi.resetModules();
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("register", () => {
  it("ends the process when the Node server starts with a variable missing", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("JOB_SECRET", "");
    await register();
    expect(process.exit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("lets the Node server start when everything is right", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    await register();
    expect(process.exit).not.toHaveBeenCalled();
  });
});
