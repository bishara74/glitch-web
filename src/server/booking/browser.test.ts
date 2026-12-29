// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { rememberBrowser } from "./browser";

const jar = new Map<string, { value: string }>();
const set = vi.fn((name: string, value: string) => void jar.set(name, { value }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set, get: (name: string) => jar.get(name) }),
}));

beforeEach(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
  jar.clear();
  set.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe("rememberBrowser", () => {
  it("sets a secret only for a browser that sent none", async () => {
    const first = await rememberBrowser();
    expect(set).toHaveBeenCalledTimes(1);
    expect(await rememberBrowser()).toEqual(first);
    expect(set).toHaveBeenCalledTimes(1);
  });
});
