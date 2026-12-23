// @vitest-environment node
import { describe, expect, it } from "vitest";
import { redact, secretsIn } from "./redact";

describe("redact", () => {
  it("hides tokens and passwords by their name, at any depth", () => {
    const value = {
      Authorization: "Bearer abc",
      AuthToken: "abc",
      list: [{ Jwt: "x", Password: "pw", TemporaryPassword: "pw2", Otp: "1234", State: "Off" }],
    };
    expect(redact(value)).toEqual({
      Authorization: "[hidden]",
      AuthToken: "[hidden]",
      list: [
        {
          Jwt: "[hidden]",
          Password: "[hidden]",
          TemporaryPassword: "[hidden]",
          Otp: "[hidden]",
          State: "Off",
        },
      ],
    });
  });

  it("hides them inside plain text", () => {
    expect(redact("sent Bearer abc.def and eyJhbGciOi.eyJzdWIi.c2ln")).toBe(
      "sent [hidden] and [hidden]",
    );
    expect(redact("Password hunter2 is too weak", ["hunter2"])).toBe(
      "Password [hidden] is too weak",
    );
    expect(redact({ hunter2: 1 }, ["hunter2"])).toEqual({ "[hidden]": 1 });
  });

  it.each(["+12025550123", "+1 202 555 0123", "(202) 555-0123", "1202-555-0123"])(
    "leaves three digits of the phone %s",
    (phone) => {
      expect(redact({ Phone: phone, BookerPhone: phone })).toEqual({
        Phone: "...123",
        BookerPhone: "...123",
      });
      expect(String(redact(`call ${phone} now`))).toMatch(/^call \(?\.\.\.123 now$/);
    },
  );

  it("hides a phone that comes as a number", () => {
    expect(redact([12025550123, 42])).toEqual(["...123", 42]);
  });

  it("hides names and email addresses", () => {
    expect(redact({ Email: "a@b.test", FirstName: "Lina", Text: "from a@b.test" })).toEqual({
      Email: "[hidden]",
      FirstName: "[hidden]",
      Text: "from [hidden]",
    });
  });

  it("leaves ids, dates and empty fields readable, and cuts long lists", () => {
    const value = {
      Uuid: "8d3f2a10-1111-4222-8333-944455556666",
      Start: "2026-12-23T10:00:00Z",
      Phone: null,
      Balance: 12.5,
    };
    expect(redact(value)).toEqual(value);
    expect(redact([1, 2, 3, 4, 5])).toEqual([1, 2, 3, "and 2 more"]);
  });
});

it("secretsIn finds the passwords of a request", () => {
  expect(secretsIn({ User: { Username: "lina", Password: "pw" } })).toEqual(["pw"]);
  expect(secretsIn({ AuthToken: "t", Duration: 60, Machines: ["m"] })).toEqual(["t"]);
});
