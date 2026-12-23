// @vitest-environment node
import { unstable_doesMiddlewareMatch as doesProxyMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "../proxy";

function target(path: string, headers: Record<string, string> = {}): string | null {
  const response = proxy(new NextRequest(`http://glitch.test${path}`, { headers }));
  return response.headers.get("location")?.replace("http://glitch.test", "") ?? null;
}

describe("the language in the address", () => {
  it("is Arabic unless the reader chose English", () => {
    expect(target("/")).toBe("/ar");
    expect(target("/", { cookie: "NEXT_LOCALE=en" })).toBe("/en");
    expect(target("/", { cookie: "NEXT_LOCALE=ar" })).toBe("/ar");
    expect(target("/", { cookie: "NEXT_LOCALE=fr" })).toBe("/ar");
    expect(target("/", { "accept-language": "en-US,en;q=0.9" })).toBe("/ar");
  });

  it("is added in front of a path, and the query stays", () => {
    expect(target("/book?seats=20,21&day=2")).toBe("/ar/book?seats=20,21&day=2");
    expect(target("/arcade")).toBe("/ar/arcade");
  });

  it("is left alone when it is there, whatever the cookie says", () => {
    expect(target("/ar", { cookie: "NEXT_LOCALE=en" })).toBeNull();
    expect(target("/en/book?day=2")).toBeNull();
  });
});

describe("an address that cannot be decoded", () => {
  const answer = (path: string, cookie = "") =>
    proxy(new NextRequest(`http://glitch.test${path}`, { headers: { cookie } }));

  it("goes to the 404 page in the reader's language", () => {
    const page = (path: string, cookie?: string) => answer(path, cookie).headers.get("location");
    expect(page("/ar/%E0%A4%A")).toBe("http://glitch.test/ar/not-found");
    expect(page("/en/%zz", "NEXT_LOCALE=ar")).toBe("http://glitch.test/en/not-found");
    expect(page("/%zz", "NEXT_LOCALE=en")).toBe("http://glitch.test/en/not-found");
  });

  it.each(["/api/%zz", "/b/%E0%A4%A", "/auth/%zz", "/ar/%zz.png"])("is a plain 404 at %s", (path) =>
    expect(answer(path).status).toBe(404),
  );

  it("is not confused with one that can", () => {
    expect(target("/%D8%B1")).toBe("/ar/%D8%B1");
    expect(target("/api/a%20b")).toBeNull();
    expect(target("/a%20b.png")).toBeNull();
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
