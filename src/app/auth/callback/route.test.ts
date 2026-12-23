// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testEnv } from "../../../../tests/e2e/test-env";
import { AuthUnavailableError } from "@/server/db/deadline";
import { GET } from "./route";

const { exchange, promote, person } = vi.hoisted(() => ({
  exchange: vi.fn(),
  promote: vi.fn(),
  person: vi.fn(),
}));
vi.mock("@/server/db/server", () => ({
  userClient: async () => ({ auth: { exchangeCodeForSession: exchange } }),
  currentUser: person,
}));
vi.mock("@/server/db/owners", () => ({ promoteListedOwner: promote }));

const user = { id: "someone" };

beforeEach(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  exchange.mockReset().mockResolvedValue({ data: { user }, error: null });
  promote.mockReset();
  person.mockReset().mockResolvedValue({ locale: "en" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** The host is another one on purpose: the redirect must not follow it. */
async function visit(query: Record<string, string>) {
  const params = new URLSearchParams(query);
  const response = await GET(new NextRequest(`http://evil.example/auth/callback?${params}`));
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return response.headers.get("location");
}

it("trades the code for a session, then goes to the page asked for", async () => {
  expect(await visit({ code: "abc", next: "/en/book?day=1" })).toBe(
    "http://localhost:3000/en/book?day=1",
  );
  expect(exchange).toHaveBeenCalledWith("abc");
  expect(promote).toHaveBeenCalledWith(user);
});

it("goes to the person's own language when no page was asked for", async () => {
  expect(await visit({ code: "abc" })).toBe("http://localhost:3000/en");
  person.mockResolvedValue(null);
  expect(await visit({ code: "abc" })).toBe("http://localhost:3000/ar");
});

it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/%2F/evil.example"])(
  "never leaves the site for next=%s",
  async (next) => {
    expect(await visit({ code: "abc", next })).toBe("http://localhost:3000/en");
    expect(await visit({ next })).toBe("http://localhost:3000/ar?sign_in=failed");
  },
);

it("says the sign-in failed when the person cancelled at Google", async () => {
  expect(await visit({ error: "access_denied", next: "/ar/book?day=1" })).toBe(
    "http://localhost:3000/ar/book?day=1&sign_in=failed",
  );
  expect(exchange).not.toHaveBeenCalled();
});

it("says so when Supabase refuses the code, and makes nobody an owner", async () => {
  exchange.mockResolvedValue({ data: { user: null }, error: new Error("bad code") });
  expect(await visit({ code: "abc" })).toBe("http://localhost:3000/ar?sign_in=failed");
  expect(promote).not.toHaveBeenCalled();
});

it("still finishes a sign-in when the language can't be read", async () => {
  person.mockRejectedValue(new AuthUnavailableError("no answer"));
  expect(await visit({ code: "abc" })).toBe("http://localhost:3000/ar");
});

it("says the sign-in failed when Supabase does not answer within 5 seconds", async () => {
  vi.useFakeTimers();
  exchange.mockReturnValue(new Promise(() => {}));
  const answered = vi.fn();
  const visited = visit({ code: "abc", next: "/en" }).then(answered);
  await vi.advanceTimersByTimeAsync(4900);
  expect(answered).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  await visited;
  expect(answered).toHaveBeenCalledWith("http://localhost:3000/en?sign_in=failed");
  expect(promote).not.toHaveBeenCalled();
});
