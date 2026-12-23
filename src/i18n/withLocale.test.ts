// @vitest-environment node
import { unstable_doesMiddlewareMatch as doesProxyMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { config, proxy } from "../proxy";

// Only the language is under test here. src/proxy.test.ts covers the two together.
vi.mock("../server/db/session", () => ({
  refreshSession: async (_request: NextRequest, response: Response) => response,
}));

async function target(path: string, headers: Record<string, string> = {}): Promise<string | null> {
  const response = await proxy(new NextRequest(`http://glitch.test${path}`, { headers }));
  return response.headers.get("location")?.replace("http://glitch.test", "") ?? null;
}

describe("the language in the address", () => {
  it("is Arabic unless the reader chose English", async () => {
    expect(await target("/")).toBe("/ar");
    expect(await target("/", { cookie: "NEXT_LOCALE=en" })).toBe("/en");
    expect(await target("/", { cookie: "NEXT_LOCALE=ar" })).toBe("/ar");
    expect(await target("/", { cookie: "NEXT_LOCALE=fr" })).toBe("/ar");
    expect(await target("/", { "accept-language": "en-US,en;q=0.9" })).toBe("/ar");
  });

  it("is added in front of a path, and the query stays", async () => {
    expect(await target("/book?seats=20,21&day=2")).toBe("/ar/book?seats=20,21&day=2");
    expect(await target("/arcade")).toBe("/ar/arcade");
  });

  it("is left alone when it is there, whatever the cookie says", async () => {
    expect(await target("/ar", { cookie: "NEXT_LOCALE=en" })).toBeNull();
    expect(await target("/en/book?day=2")).toBeNull();
  });
});

describe("an address that cannot be decoded", () => {
  const answer = (path: string, cookie = "") =>
    proxy(new NextRequest(`http://glitch.test${path}`, { headers: { cookie } }));

  it("goes to the 404 page in the reader's language", async () => {
    const page = async (path: string, cookie?: string) =>
      (await answer(path, cookie)).headers.get("location");
    expect(await page("/ar/%E0%A4%A")).toBe("http://glitch.test/ar/not-found");
    expect(await page("/en/%zz", "NEXT_LOCALE=ar")).toBe("http://glitch.test/en/not-found");
    expect(await page("/%zz", "NEXT_LOCALE=en")).toBe("http://glitch.test/en/not-found");
  });

  it.each(["/api/%zz", "/b/%E0%A4%A", "/auth/%zz", "/ar/%zz.png"])(
    "is a plain 404 at %s",
    async (path) => expect((await answer(path)).status).toBe(404),
  );

  it("is not confused with one that can", async () => {
    expect(await target("/%D8%B1")).toBe("/ar/%D8%B1");
    expect(await target("/api/a%20b")).toBeNull();
    expect(await target("/a%20b.png")).toBeNull();
  });
});

describe("the proxy", () => {
  const matches = (url: string) => doesProxyMatch({ config, nextConfig: {}, url });

  it.each([
    "/",
    "/ar",
    "/en/book",
    "/book",
    "/apis",
    "/authors",
    "/bookings",
    "/ar/%zz",
    "/api/%zz",
  ])("runs on %s", (url) => expect(matches(url)).toBe(true));

  it.each([
    ...["/api/jobs/tick", "/api", "/auth/callback", "/b/G7K4QD", "/favicon.ico", "/sw.js"],
    ...["/_next/static/chunks/a.js", "/icons/192.png"],
  ])("skips %s", (url) => expect(matches(url)).toBe(false));
});
