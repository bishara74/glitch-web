// @vitest-environment node
import type { User } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { neverAnswers } from "./testing/fake-session";

// Fresh modules each time, because the checked environment is kept after its first use.
async function promote(user: Partial<User>) {
  const { promoteListedOwner } = await import("./owners");
  await promoteListedOwner({ id: "someone", ...user } as User);
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetModules();
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("OWNER_EMAILS", "Owner@example.test, second@example.test");
  fetchMock.mockReset().mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const verified = { email_confirmed_at: "2026-12-23T00:00:00Z" };

it("asks for the owner role for a listed, verified email", async () => {
  await promote({ email: "OWNER@example.test", ...verified });
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "PATCH", body: '{"role":"owner"}' });
  // A deleted profile stays as it is.
  const { searchParams } = new URL(String(fetchMock.mock.calls[0]?.[0]));
  expect(Object.fromEntries(searchParams)).toEqual({
    id: "eq.someone",
    role: "neq.owner",
    deleted_at: "is.null",
  });
});

it("gives up after 3 seconds without failing the sign-in", async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock.mockImplementation(neverAnswers);
  const done = promote({ email: "owner@example.test", ...verified });
  await vi.advanceTimersByTimeAsync(3000);
  await expect(done).resolves.toBeUndefined();
  expect(log).toHaveBeenCalledOnce();
});

it.each([
  ["an unverified email", { email: "owner@example.test" }],
  ["an email that is not listed", { email: "other@example.test", ...verified }],
  ["no email", { ...verified }],
  ["an empty email", { email: "", ...verified }],
  [
    "a listed email that only the person claims",
    { email: "x@example.test", ...verified, user_metadata: { email: "owner@example.test" } },
  ],
])("does nothing for %s", async (_case, user) => {
  await promote(user);
  expect(fetchMock).not.toHaveBeenCalled();
});
