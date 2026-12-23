// @vitest-environment node
import { unstable_doesMiddlewareMatch as doesProxyMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../tests/e2e/test-env";
import { config, proxy } from "./proxy";
import {
  cookieValue,
  neverAnswers,
  person,
  sessionCookieName,
  sessionEnding,
} from "./server/db/testing/fake-session";

const site = "http://glitch.test";
const fetchMock = vi.fn<typeof fetch>();

/** A visit by someone whose session just ran out, and who chose English with the switch. */
const visit = (path: string) =>
  proxy(
    new NextRequest(site + path, {
      headers: {
        cookie: `NEXT_LOCALE=en; ${sessionCookieName}=${cookieValue(sessionEnding(-10))}`,
      },
    }),
  );

beforeEach(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock
    .mockReset()
    .mockImplementation(async (input) =>
      Response.json(String(input).includes("/token") ? sessionEnding(3600, "new-token") : person),
    );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("language and session together", () => {
  it.each([
    ["/", `${site}/en`],
    ["/book?day=2", `${site}/en/book?day=2`],
    ["/%D8%B1?day=2", `${site}/en/%D8%B1?day=2`],
    ["/ar/book", null],
    ["/en", null],
  ])("%s keeps its redirect and carries the renewed session", async (path, location) => {
    const response = await visit(path);
    expect(response.status).toBe(location ? 307 : 200);
    expect(response.headers.get("location")).toBe(location);
    // One cookie: the chosen language is neither lost nor written again.
    expect(response.cookies.getAll().map(({ name }) => name)).toEqual([sessionCookieName]);
    expect(response.headers.getSetCookie()).toHaveLength(1);
    const value = response.cookies.get(sessionCookieName)?.value.replace("base64-", "") ?? "";
    expect(Buffer.from(value, "base64url").toString()).toContain("new-token");
  });

  it.each(["/api/map%20state", "/auth/callback%20", "/b/G7%4BQD", "/a%20b.png", "/api/%zz"])(
    "%s passes with its cookies untouched",
    async (path) => {
      const response = await visit(path);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(response.headers.get("location")).toBeNull();
    },
  );

  it("does not run on the callback, however its code and next are encoded", () => {
    const url = "/auth/callback?code=a%2Bb%2Fc&next=%2Fen%2Fbook%3Fname%3D%25D8%25B1";
    expect(doesProxyMatch({ config, nextConfig: {}, url })).toBe(false);
  });

  it("opens the right language after 3 seconds when Supabase never answers", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(neverAnswers);
    const answered = vi.fn();
    const visits = Promise.all([visit("/ar"), visit("/")]).then(answered);
    await vi.advanceTimersByTimeAsync(2900);
    expect(answered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    await visits;
    const [page, redirect] = answered.mock.calls[0]?.[0] as [Response, Response];
    expect(page.status).toBe(200);
    expect(redirect.headers.get("location")).toBe(`${site}/en`);
    expect([...page.headers.getSetCookie(), ...redirect.headers.getSetCookie()]).toEqual([]);
  });
});
