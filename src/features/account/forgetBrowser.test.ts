// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";

const set = vi.fn();
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ set, get: () => undefined, getAll: () => [] }),
}));

beforeEach(() => {
  // The environment is read once: a new address needs a new module.
  vi.resetModules();
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  set.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("forgetThisBrowser", () => {
  it.each([
    ["http://localhost:3000", "glitch-browser", false],
    ["https://glitch.example", "__Host-glitch-browser", true],
  ])("%s: takes our cookie back as it was set, and no other", async (site, name, secure) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", site);
    const { forgetThisBrowser } = await import("./bookingActions");
    expect(await forgetThisBrowser()).toEqual({ ok: true });
    // The session's cookies are not named: somebody signed in stays signed in.
    expect(set.mock.calls).toEqual([
      [name, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 }],
    ]);
  });

  it("says so when the cookie could not be taken", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    set.mockImplementation(() => {
      throw new Error("no");
    });
    const { forgetThisBrowser } = await import("./bookingActions");
    expect(await forgetThisBrowser()).toEqual({ ok: false });
  });
});
