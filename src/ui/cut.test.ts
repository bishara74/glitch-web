import { describe, expect, it } from "vitest";
import { cut } from "./cut";

describe("cut", () => {
  it("draws the ring on the element itself unless told otherwise", () => {
    expect(cut("md")).toBe("cut cut-md");
    expect(cut("sm", { ring: "within" })).toBe("cut cut-sm cut-ring-within");
  });
});
