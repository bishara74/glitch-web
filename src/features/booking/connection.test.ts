import { afterEach, describe, expect, it, vi } from "vitest";
import { findByFetch, reachSite } from "./connection";

afterEach(() => vi.unstubAllGlobals());

const key = "00000000-0000-4000-8000-000000000001";
const answers = (body: unknown, status = 200) => {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

describe("findByFetch", () => {
  it("posts the key, with a deadline", async () => {
    const fetch = answers({ status: "found", id: "abc" });
    await expect(findByFetch(key)).resolves.toEqual({ status: "found", id: "abc" });
    expect(fetch).toHaveBeenCalledWith(
      "/api/booking/find",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ key }),
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it("knows nothing from an error page", async () => {
    answers({ status: "none" }, 500);
    await expect(findByFetch(key)).resolves.toEqual({ status: "unavailable" });
  });

  it.each([{ status: "found" }, { status: "maybe" }, "none"])("refuses %j", async (body) => {
    answers(body);
    await expect(findByFetch(key)).rejects.toThrow();
  });
});

it("reaches the site when anything answers, and not when nothing does", async () => {
  answers(null, 404);
  await expect(reachSite()).resolves.toBe(true);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  await expect(reachSite()).resolves.toBe(false);
});
