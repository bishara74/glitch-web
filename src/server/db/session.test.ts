// @vitest-environment node
import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { refreshSession } from "./session";

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated" };

function sessionEnding(inSeconds: number, refreshToken: string) {
  const exp = Math.floor(Date.now() / 1000) + inSeconds;
  const header = base64url({ alg: "HS256", typ: "JWT" });
  const payload = base64url({ sub: user.id, exp });
  return {
    access_token: `${header}.${payload}.${base64url({})}`,
    refresh_token: refreshToken,
    expires_at: exp,
    expires_in: inSeconds,
    token_type: "bearer",
    user,
  };
}

const requestWith = (cookie?: string) =>
  new NextRequest("http://localhost:3000/ar", { headers: cookie ? { cookie } : {} });

const cookieFor = (session: object) => `sb-localhost-auth-token=base64-${base64url(session)}`;

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("costs a visitor nothing", async () => {
  const response = NextResponse.next();
  expect(await refreshSession(requestWith(), response)).toBe(response);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(response.cookies.getAll()).toEqual([]);
});

it("puts a renewed session on the response it was given, and keeps what that held", async () => {
  fetchMock.mockImplementation(async (input) =>
    Response.json(String(input).includes("/token") ? sessionEnding(3600, "new-token") : user),
  );
  const response = NextResponse.rewrite("http://localhost:3000/ar/book");
  response.cookies.set("NEXT_LOCALE", "ar");

  expect(
    await refreshSession(requestWith(cookieFor(sessionEnding(-10, "old-token"))), response),
  ).toBe(response);

  const cookie = response.cookies.get("sb-localhost-auth-token");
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
  expect(response.cookies.get("sb-localhost-auth-token")).toMatchObject({ value: "", maxAge: 0 });
});

it.each(["base64-%%%", "base64-bm90IGpzb24", "nonsense", '{"access_token":"a.b.c"}'])(
  "lets the page load with a damaged cookie: %s",
  async (value) => {
    const request = requestWith(`sb-localhost-auth-token=${encodeURIComponent(value)}`);
    const response = await refreshSession(request, NextResponse.next());
    expect(response.status).toBe(200);
  },
);
