import { describe, expect, it } from "vitest";
import { safePath } from "./safe-path";

describe("safePath", () => {
  it.each(["/", "/ar", "/en/book?day=2026-12-24&from=%2Far#map", "/b/AB12CD"])(
    "keeps %s",
    (path) => {
      expect(safePath(path)).toBe(path);
    },
  );

  it.each([
    "https://evil.example",
    "//evil.example",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    " //evil.example",
    "/.//evil.example",
    "/ar/..//evil.example",
    "/%2Fevil.example",
    "/%2f%2fevil.example",
    "/%5Cevil.example",
    "/%252Fevil.example",
    "/%2e//evil.example",
    "/ar//evil.example",
    "javascript:alert(1)",
    "evil.example",
    "@evil.example",
    "",
    `/${"a".repeat(1000)}`,
  ])("refuses %j", (path) => {
    expect(safePath(path)).toBeUndefined();
  });

  it.each([null, undefined, 5, ["/ar"], {}])("refuses %j, which is not text", (value) => {
    expect(safePath(value)).toBeUndefined();
  });
});
