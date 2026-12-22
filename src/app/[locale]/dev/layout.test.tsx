import { afterEach, describe, expect, it, vi } from "vitest";
import DevLayout from "./layout";

const props = { children: "dev page", params: Promise.resolve({ locale: "ar" }) };

afterEach(() => vi.unstubAllEnvs());

describe("dev pages", () => {
  it("are a 404 on the live site", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(() => DevLayout(props)).toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it.each(["", "preview", "development"])('open when VERCEL_ENV is "%s"', (value) => {
    vi.stubEnv("VERCEL_ENV", value);
    expect(DevLayout(props)).toBe("dev page");
  });
});
