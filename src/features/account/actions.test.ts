// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { signInWithGoogle } from "./actions";

const jar = vi.hoisted(() => new Map<string, { value: string; httpOnly?: boolean }>());
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, { value }]) => ({ name, value })),
    set: (name: string, value: string, options: { httpOnly?: boolean }) =>
      void jar.set(name, { value, httpOnly: options.httpOnly }),
  }),
}));

beforeEach(() => {
  jar.clear();
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
});
afterEach(() => void vi.unstubAllEnvs());

/** The parts of the address that matter, after checking that the action worked. */
async function begin(next?: string) {
  const result = await signInWithGoogle(next);
  if (!result.ok) throw new Error(result.error.code);
  const url = new URL(result.data.url);
  return { url, returnTo: url.searchParams.get("redirect_to") };
}

it("returns Supabase's address for Google, and keeps the other half of the code in a cookie", async () => {
  const { url, returnTo } = await begin("/ar/book?day=1");
  expect(url.origin + url.pathname).toBe("http://localhost:54321/auth/v1/authorize");
  expect(url.searchParams.get("provider")).toBe("google");
  expect(url.searchParams.get("code_challenge_method")).toBe("s256");
  expect(url.searchParams.get("prompt")).toBe("select_account");
  expect(returnTo).toBe("http://localhost:3000/auth/callback?next=%2Far%2Fbook%3Fday%3D1");
  expect([...jar.keys()].some((name) => name.endsWith("-code-verifier"))).toBe(true);
  expect([...jar.values()].every(({ httpOnly }) => httpOnly)).toBe(true);
});

it.each([undefined, "//evil.example", "https://evil.example"])(
  "comes back without a page for %s",
  async (next) => {
    expect((await begin(next)).returnTo).toBe("http://localhost:3000/auth/callback");
  },
);
