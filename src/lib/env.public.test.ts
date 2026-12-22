import { afterEach, describe, expect, it, vi } from "vitest";
import { publicEnv } from "./env.public";

afterEach(() => vi.unstubAllEnvs());

describe("publicEnv", () => {
  it.each([
    "NEXT_PUBLIC_SITE_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  ] as const)("gives %s, and names it when it is missing", (name) => {
    vi.stubEnv(name, " a-value\n");
    expect(publicEnv[name]).toBe("a-value");
    vi.stubEnv(name, "");
    expect(() => publicEnv[name]).toThrow(`${name} is missing`);
  });
});
