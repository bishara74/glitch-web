// @vitest-environment node
import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { refreshSession } from "./session";
import {
  cookieValue,
  neverAnswers,
  person,
  sessionCookieName,
  sessionEnding,
} from "./testing/fake-session";

const requestWith = (cookie?: string) =>
  new NextRequest("http://localhost:3000/ar", { headers: cookie ? { cookie } : {} });

const cookieFor = (session: object) => `${sessionCookieName}=${cookieValue(session)}`;

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("costs a visitor nothing", async () => {
  const response = NextResponse.next();
  expect(await refreshSession(requestWith(), response)).toBe(response);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(response.cookies.getAll()).toEqual([]);
});

it("puts a renewed session on the response it was given, and keeps what that held", async () => {
  fetchMock.mockImplementation(async (input) =>
    Response.json(String(input).includes("/token") ? sessionEnding(3600, "new-token") : person),
  );
  const response = NextResponse.rewrite("http://localhost:3000/ar/book");
  response.cookies.set("NEXT_LOCALE", "ar");

  expect(
    await refreshSession(requestWith(cookieFor(sessionEnding(-10, "old-token"))), response),
  ).toBe(response);

  const cookie = response.cookies.get(sessionCookieName);
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  const saved = Buffer.from(cookie?.value.replace("base64-", "") ?? "", "base64url").toString();
  expect(saved).toContain("new-token");
  expect(response.cookies.get("NEXT_LOCALE")?.value).toBe("ar");
  expect(response.headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/ar/book");
  expect(response.headers.get("cache-control")).toContain("no-store");
});

it("removes a session that Supabase no longer accepts", async () => {
  fetchMock.mockImplementation(async () =>
    Response.json({ code: "refresh_token_not_found", message: "gone" }, { status: 400 }),
  );
  const request = requestWith(cookieFor(sessionEnding(-10, "old-token")));
  const response = await refreshSession(request, NextResponse.next());
  expect(response.cookies.get(sessionCookieName)).toMatchObject({ value: "", maxAge: 0 });
});

it("keeps the session when Supabase answers 429, and does not ask again", async () => {
  fetchMock.mockImplementation(async () =>
    Response.json({ code: "over_request_rate_limit", message: "slow down" }, { status: 429 }),
  );
  const request = requestWith(cookieFor(sessionEnding(-10)));
  const response = await refreshSession(request, NextResponse.next());
  expect(response.cookies.getAll()).toEqual([]);
  expect(request.cookies.get(sessionCookieName)?.value).not.toBe("");
  expect(fetchMock).toHaveBeenCalledOnce();
});

it.each(["base64-%%%", "base64-bm90IGpzb24", "nonsense", '{"access_token":"a.b.c"}'])(
  "lets the page load with a damaged cookie: %s",
  async (value) => {
    const request = requestWith(`${sessionCookieName}=${encodeURIComponent(value)}`);
    const response = await refreshSession(request, NextResponse.next());
    expect(response.status).toBe(200);
  },
);

describe("when Supabase does not answer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  /** Starts a renewal of an expired session and lets the 3 seconds pass. */
  async function renewUntilTheDeadline() {
    const response = NextResponse.next();
    const done = vi.fn();
    const renewal = refreshSession(requestWith(cookieFor(sessionEnding(-10))), response).then(done);
    await vi.advanceTimersByTimeAsync(2900);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    await renewal;
    expect(done).toHaveBeenCalledWith(response);
    return response;
  }

  it.each<[string, typeof fetch]>([
    ["never answers", neverAnswers],
    ["refuses the connection", () => Promise.reject(new TypeError("fetch failed"))],
    ["answers 503", async () => Response.json({}, { status: 503 })],
  ])("shows the page after 3 seconds and keeps the session: %s", async (_case, answer) => {
    fetchMock.mockImplementation(answer);
    const response = await renewUntilTheDeadline();
    // Long enough for every retry of the library to have ended.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(response.cookies.getAll()).toEqual([]);
  });

  it.each<[string, () => Response]>([
    ["a new session", () => Response.json(sessionEnding(3600, "new-token"))],
    [
      "a refusal",
      () => Response.json({ code: "refresh_token_not_found", message: "gone" }, { status: 400 }),
    ],
  ])("ignores %s that arrives late", async (_case, answer) => {
    // Deaf to the signal, as an answer already on its way would be.
    fetchMock.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(answer()), 5000)),
    );
    const response = await renewUntilTheDeadline();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(response.cookies.getAll()).toEqual([]);
  });
});

it.each([
  ["https://glitch.example.test", true],
  ["http://localhost:3000", undefined],
])("on %s the cookie's Secure mark is %s", async (site, secure) => {
  // The checked environment is kept after its first use, so load it afresh.
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", site);
  const fresh = await import("./session");
  fetchMock.mockImplementation(async (input) =>
    Response.json(String(input).includes("/token") ? sessionEnding(3600) : person),
  );
  const request = requestWith(cookieFor(sessionEnding(-10)));
  const response = await fresh.refreshSession(request, NextResponse.next());
  const cookie = response.cookies.get(sessionCookieName);
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.secure || undefined).toBe(secure);
});
