// @vitest-environment node
import { describe, expect, it } from "vitest";
import { describeBody, privateValues, redactText, safePath } from "./redact";

// Measure CPU work so another process competing for the CPU cannot fail the regression check.
function cpuMilliseconds(start: NodeJS.CpuUsage): number {
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}

describe("redactText", () => {
  it("hides tokens and email addresses", () => {
    expect(redactText("sent Bearer abc.def and eyJhbGciOi.eyJzdWIi.c2ln to a@b.test")).toBe(
      "sent [hidden] and [hidden] to [hidden]",
    );
  });

  it.each([
    "+12025550123",
    "+1 202 555 0123",
    "1202-555-0123",
    "(1202) 555 0123",
    "1202/555/0123",
    "1202\u2013555\u20130123",
    "\u2066+1202\u2069 555 0123",
    "%2B1%20202%20555%200123",
    "%2B1+202+555+0123",
  ])("leaves three digits of the phone %s", (phone) => {
    const text = redactText(`call ${phone} now, or x${phone}`);
    expect(text).toContain("...123 now");
    expect(text).not.toMatch(/\d{4}|555/);
  });

  it("does the same with Arabic and Persian digits", () => {
    expect(redactText("رقم ٠١٢٠٢٥٥٥٠١٢٣ مستعمل")).toBe("رقم ...١٢٣ مستعمل");
    expect(redactText("۰۱۲۰۲۵۵۵۰۱۲۳")).toBe("...۱۲۳");
  });

  it("hides a URL-encoded email address", () => {
    expect(redactText("?Email=lina.k%40example.test&x=1")).toBe("[hidden]");
  });

  it(
    "hides everything when the values to hide are too long for a pattern",
    { timeout: 30_000 },
    () => {
      expect(redactText("Notes: private", ["é".repeat(2_000_000)])).toBe("[hidden]");
    },
  );

  it("hides a known value raw, JSON-escaped, as .NET escapes it, and URL-encoded", () => {
    const password = `a"b\\c&d é`;
    const forms = [
      password,
      JSON.stringify(password).slice(1, -1),
      "a\\u0022b\\\\c\\u0026d \\u00E9",
      encodeURIComponent(password),
      encodeURIComponent(password).replaceAll("%20", "+"),
    ];
    for (const form of forms) {
      expect(redactText(`The password ${form} is weak`, [password])).toBe(
        "The password [hidden] is weak",
      );
    }
  });

  it("hides names in any case, longest first", () => {
    const hide = privateValues({ Username: "lina", FirstName: "Lina", LastName: "Khoury Saba" });
    expect(redactText("Username LINA is taken by Lina Khoury", hide)).toBe(
      "Username [hidden] is taken by [hidden] [hidden]",
    );
  });

  describe("at the cut", () => {
    const upTo = (length: number) => "word ".repeat(length / 5);

    it.each([
      ["a known value", "hunter2secret"],
      ["a known value with spaces", "correct horse battery"],
      ["a phone", "+1 202 555 0123"],
      ["an email address", "lina.khoury@example.test"],
      ["a JWT", ["eyJhbGciOi", "eyJzdWIi", "c2ln"].join(".")],
    ])("leaves no part of %s", (_what, value) => {
      const hide = ["hunter2secret", "correct horse battery"];
      for (let before = 960; before <= 1000; before++) {
        const text = redactText(`${upTo(1000).slice(0, before)} ${value} ${upTo(500)}`, hide);
        const rest = text.replaceAll(/word|wor|wo|\bw\b|\[hidden\]|\[cut\]|\.\.\.123|\s/g, "");
        expect(rest, `${before}: ${text.slice(-60)}`).toBe("");
      }
    });
  });

  it.each(["a", "a.", "eyJ", "eyJa.", "a@", "1", "1 ", "bearer "])(
    "is quick with a megabyte of %j",
    (piece) => {
      const text = piece.repeat(1_000_000 / piece.length);
      const start = process.cpuUsage();
      redactText(text, ["hunter2", "aaaaaaaaab"]);
      describeBody({ Message: text, Other: text }, ["hunter2"]);
      expect(cpuMilliseconds(start)).toBeLessThan(500);
    },
  );
});

describe("describeBody", () => {
  it("shows a key only when it is a field, not when it may be data", () => {
    expect(describeBody({ "Omar Zed": 5, Omar: 5 })).toEqual({
      "<key 1>": "<number>",
      "<key 2>": "<number>",
    });
    const id = "8d3f2a10-1111-4222-8333-944455556666";
    expect(describeBody({ Balances: { [id]: 5, omar: 5 }, NewField: 1, "omar zed": 1 })).toEqual({
      Balances: { [id]: "<number>", "<key 2>": "<number>" },
      NewField: "<number>",
      "<key 3>": "<number>",
    });
    expect(safePath(["Balances", "Omar", 3])).toBe("Balances.<key>.3");
  });

  it("shows an id only when it is one", () => {
    expect(describeBody({ UserUuid: "omar", MachineUuids: ["omar"] })).toEqual({
      UserUuid: "<text>",
      MachineUuids: ["<text>"],
    });
  });

  it("is quick with a wide and deep answer", () => {
    let wide: unknown = "Omar";
    for (let level = 0; level < 5; level++) {
      const inner = wide;
      wide = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`Message${i || ""}`, inner]));
    }
    const hide = Array.from({ length: 50 }, (_, i) => `private value ${i}`);
    const start = process.cpuUsage();
    const text = JSON.stringify(describeBody(wide, hide));
    expect(cpuMilliseconds(start)).toBeLessThan(500);
    expect(text).toContain("<more>");
    expect(text.length).toBeLessThan(20_000);
  });

  it("shows the values of harmless fields and only the type of the rest", () => {
    const id = "8d3f2a10-1111-4222-8333-944455556666";
    const body = {
      BookingUuid: id,
      Start: "2026-12-23T10:00:00Z",
      State: "Off",
      ErrorCode: "Bad",
      Message: "Call 12025550123",
      Balance: 12.5,
      IsVip: true,
      Nothing: null,
    };
    expect(describeBody(body)).toEqual({
      ...body,
      Message: "Call ...123",
      Balance: "<number>",
      IsVip: "<boolean>",
    });
  });

  it.each([
    ...["Name", "Customer", "Surname", "Guests", "Address", "Pin", "Pass", "Credential"],
    ...["SessionId", "Phone", "Email", "Password", "Jwt", "Value"],
  ])("never shows the value of %s", (key) => {
    const text = JSON.stringify(
      describeBody({ [key]: "private", State: "Off", Items: [{ [key]: ["private"], State: "" }] }),
    );
    expect(text).toContain(key);
    expect(text).not.toContain("private");
    expect(describeBody({ [key]: 4321, State: "Off" })).toEqual({
      [key]: "<number>",
      State: "Off",
    });
  });

  it("shows nothing of an answer that is one text", () => {
    expect(describeBody("<html>Lina</html>")).toBe("<text>");
  });

  it("stops at a depth, and cuts long lists and wide objects", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 50_000; i++) deep = { a: deep };
    expect(JSON.stringify(describeBody(deep))).toContain("<deeper>");
    expect(describeBody([1, 2, 3, 4, 5])).toEqual([...Array(3).fill("<number>"), "and 2 more"]);
    const wide = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`k${i}`, i]));
    expect(Object.keys(describeBody(wide) as object)).toHaveLength(30);
  });
});

it("privateValues finds what a request says about a person, and leaves our own fields", () => {
  const User = { Username: "lina", FirstName: "Lina Marie", Password: "x", Phone: "+12025550123" };
  expect(privateValues({ User }).sort()).toEqual(
    ["+12025550123", "Lina", "Lina Marie", "Marie", "lina", "lina", "x"].sort(),
  );
  const booking = { Machines: ["m-1"], Start: "2026-12-23", Metadata: { controllers: "2" } };
  expect(privateValues({ ...booking, "UserUuids[]": ["u-1"], Duration: 60 })).toEqual([]);
});
