// @vitest-environment node
import { describe, expect, it } from "vitest";
import { errorFromAnswer } from "./errors";

describe("errorFromAnswer", () => {
  it.each([
    [400, "validation"],
    [401, "auth"],
    [403, "auth"],
    [404, "not_found"],
    [409, "conflict"],
    [415, "validation"],
    [429, "rate_limited"],
  ] as const)("a write refused with %i is `%s`, and nothing changed", (status, kind) => {
    const error = errorFromAnswer("bookings/create", "write", status, {});
    expect(error).toEqual({ kind, status, message: `ggLeap answered ${status}` });
  });

  it.each([
    [302, "server"],
    [408, "timeout"],
    [500, "server"],
    [503, "server"],
  ] as const)("after a %i a write may have been carried out", (status, kind) => {
    const error = errorFromAnswer("bookings/create", "write", status, "<html>");
    expect(error).toMatchObject({ kind, outcome: "unknown" });
    expect(errorFromAnswer("machines/get-all", "read", status, "")).not.toHaveProperty("outcome");
  });

  it("a 409 on money may be a repeat of a top-up that worked", () => {
    const error = errorFromAnswer("users/add-balance", "write", 409, {});
    expect(error).toMatchObject({ kind: "conflict", outcome: "unknown" });
  });

  it("tells the daily quota from the minute, and names the bad fields", () => {
    const daily = { ErrorCode: "QuotaExceeded" };
    expect(errorFromAnswer("machines/get-all", "read", 429, daily).kind).toBe("quota_exhausted");
    const bad = { ValidationFailures: [{ PropertyName: "Start", Message: "in the past" }] };
    expect(errorFromAnswer("bookings/create", "write", 400, bad).fields).toEqual(["Start"]);
  });
});
