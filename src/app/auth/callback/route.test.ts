// @vitest-environment node
import { NextRequest } from "next/server";
import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testEnv } from "../../../../tests/e2e/test-env";
import { AuthUnavailableError } from "@/server/db/deadline";
import { GET } from "./route";

const { exchange, claims, promote, person } = vi.hoisted(() => ({
  exchange: vi.fn(),
  claims: vi.fn(),
  promote: vi.fn(),
  person: vi.fn(),
}));
vi.mock("@/server/db/server", () => ({
  userClient: async () => ({ auth: { exchangeCodeForSession: exchange, getClaims: claims } }),
  currentUser: person,
}));
vi.mock("@/server/db/owners", () => ({ promoteListedOwner: promote }));

const user = {
  id: "someone",
  email: "owner@example.test",
  email_confirmed_at: "2026-12-26T00:00:00Z",
  identities: [{ provider: "google", identity_data: { email: "owner@example.test" } }],
};

beforeEach(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("OWNER_EMAILS", user.email);
  exchange
    .mockReset()
    .mockResolvedValue({ data: { user, session: { access_token: "fake" } }, error: null });
  claims
    .mockReset()
    .mockResolvedValue({ data: { claims: { sub: user.id, amr: [{ method: "oauth" }] } } });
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

it("does not promote an existing Google identity from an email OTP session", async () => {
  claims.mockResolvedValue({ data: { claims: { sub: user.id, amr: [{ method: "otp" }] } } });
  await visit({ code: "abc" });
  expect(promote).not.toHaveBeenCalled();
});

it("finishes the sign-in without promoting the owner when Google session verification is unavailable", async () => {
  claims.mockResolvedValue({
    data: null,
    error: new AuthRetryableFetchError("fetch failed", 0),
  });
  expect(await visit({ code: "abc", next: "/en/book?day=1" })).toBe(
    "http://localhost:3000/en/book?day=1",
  );
  expect(claims).toHaveBeenCalledWith("fake");
  expect(promote).not.toHaveBeenCalled();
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
    expect(await visit({ next })).toBe("http://localhost:3000/?sign_in=failed");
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
  expect(await visit({ code: "abc" })).toBe("http://localhost:3000/?sign_in=failed");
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
