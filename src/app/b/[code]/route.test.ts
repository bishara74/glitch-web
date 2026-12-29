// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET } from "./route";

async function open(code: string, cookie = "") {
  const request = new NextRequest("http://localhost/b/x", { headers: { cookie } });
  return GET(request, { params: Promise.resolve({ code }) });
}

describe("GET /b/[code]", () => {
  it.each([
    ["", "/ar/book/done/ABC234"],
    ["NEXT_LOCALE=ar", "/ar/book/done/ABC234"],
    ["NEXT_LOCALE=en", "/en/book/done/ABC234"],
    ["NEXT_LOCALE=he", "/ar/book/done/ABC234"],
  ])("sends the cookie %j to %s, and is never cached", async (cookie, where) => {
    const response = await open("abc234", cookie);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(where);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each(["", "abc", "ABC2345", "ABCDE1", "ABC 23", "../..//evil.test", "<script>", "%0d%0a"])(
    "leads %j to the same kind of page, without repeating it",
    async (code) => {
      const response = await open(code, "NEXT_LOCALE=en");
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("/en/book/done/unknown");
    },
  );
});
