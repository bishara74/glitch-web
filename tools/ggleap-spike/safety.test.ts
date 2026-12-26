// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fakeIds } from "../fake-ggleap/seed";
import { explain } from "./calls";
import { runContract } from "./contract";
import { Cleaner } from "./clean";
import { BlockedWrite, Gate } from "./gate";
import { Journal } from "./journal";
import { memoryStore, noCalls } from "./memory-store";
import { runSpike } from "./run";
import { discountForm } from "./spikes/s5";
import { percentile } from "./spikes/s6";
import { spikes } from "./spikes";
import { readTarget } from "./target";
import { createTestWorld, TOKEN } from "./testing";
import { plainName } from "./words";

const folders: string[] = [];
function newJournal(): Journal {
  const folder = mkdtempSync(join(tmpdir(), "glitch-journal-"));
  folders.push(folder);
  return new Journal(join(folder, "list.json"), Date.now);
}
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("the gate", () => {
  const Booking = { Name: "x", Duration: 60, Machines: [], Start: "2026-12-24T10:00:00Z" };

  it("lets reads through, and a write only after a yes and only as often as announced", () => {
    const gate = new Gate(newJournal());
    gate.check("machines/get-all", {});
    expect(() => gate.check("bookings/create", { Booking })).toThrow(BlockedWrite);
    gate.allow({ "bookings/create": 1 });
    gate.check("bookings/create", { Booking });
    expect(() => gate.check("bookings/create", { Booking })).toThrow(BlockedWrite);
  });

  it("never changes or deletes what is not in the journal, not even after a yes", () => {
    const gate = new Gate(newJournal());
    gate.testCustomer = "the-test-customer";
    gate.allow({
      "bookings/update": 9,
      "bookings/reassign-booked-machine": 9,
      "consoles/user-action": 9,
      "user-groups/apply-free-group": 9,
      "users/add-balance": 9,
      "users/reset-password": 9,
    });
    for (const [endpoint, input] of [
      ["bookings/update", { BookingUuid: "theirs" }],
      ["bookings/delete", { BookingUuid: "theirs" }],
      ["bookings/finish", { BookingUuid: "theirs" }],
      ["bookings/reassign-booked-machine", { MachineUuid: "pc", BookingUuids: ["theirs"] }],
      ["users/delete", { Uuid: "the-test-customer" }],
      ["users/reset-password", { Uuid: "the-test-customer" }],
      ["users/add-balance", { Uuid: "somebody" }],
      ["transactions/refund", { TransactionUuid: "theirs" }],
      ["consoles/user-action", { DeviceUuid: "d", UserUuid: "u", Action: "Logout" }],
      ["user-groups/apply-free-group", { UserUuids: ["u"], UserGroupUuid: "g" }],
    ] as const) {
      expect(() => gate.check(endpoint, input), endpoint).toThrow(BlockedWrite);
    }
  });
});

describe("the target", () => {
  const real = "https://api.ggleap.com/production";

  it.each([
    [{}, "GGLEAP_BASE_URL=https://api.ggleap.com/production"],
    [{ GGLEAP_BASE_URL: real }, "GGLEAP_AUTH_TOKEN="],
    [{ GGLEAP_BASE_URL: "https://api.ggleap.com.evil.test/", GGLEAP_AUTH_TOKEN: TOKEN }, "sent"],
    [{ GGLEAP_BASE_URL: "http://api.ggleap.com/", GGLEAP_AUTH_TOKEN: TOKEN }, "sent"],
    [{ GGLEAP_BASE_URL: "http://localhost.evil.test/", GGLEAP_AUTH_TOKEN: TOKEN }, "sent"],
    [{ GGLEAP_BASE_URL: "no address", GGLEAP_AUTH_TOKEN: TOKEN }, "full address"],
  ])("%#: stops with a plain sentence, and never with the token", (env, text) => {
    let message = "";
    try {
      readTarget(env);
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain(text);
    expect(message).not.toContain(TOKEN);
  });

  it("knows the fake from the real one", () => {
    const token = { GGLEAP_AUTH_TOKEN: TOKEN };
    expect(readTarget({ GGLEAP_BASE_URL: real, ...token }).isLocal).toBe(false);
    expect(readTarget({ GGLEAP_BASE_URL: "http://localhost:4010", ...token }).isLocal).toBe(true);
  });
});

describe("the limits without a database", () => {
  it("are 20 calls and 5 sign-ins in 62 seconds, also over two runs", async () => {
    let time = Date.parse("2026-12-23T10:00:00Z");
    const state = noCalls();
    const make = () => memoryStore({ now: () => time, state, save: () => undefined }).limited;
    const signIn = "authorization/public-api/auth";
    for (let i = 0; i < 5; i++)
      expect((await make().takeCall(signIn, "interactive")).verdict).toBe("ok");
    expect((await make().takeCall(signIn, "interactive")).verdict).toBe("rate_limited");
    for (let i = 0; i < 15; i++) {
      expect((await make().takeCall("machines/get-all", "interactive")).verdict).toBe("ok");
    }
    const full = await make().takeCall("machines/get-all", "interactive");
    expect(full).toEqual({ verdict: "rate_limited", retry_at: new Date(time + 62_000) });
    // The clock was wrong and is set back by an hour: nobody waits an hour for that.
    const before = time;
    time -= 3_600_000;
    expect(
      (
        await memoryStore({
          now: () => time,
          state: structuredClone(state),
          save: () => undefined,
        }).limited.takeCall("machines/get-all", "interactive")
      ).verdict,
    ).toBe("ok");
    time = before + 62_000;
    expect((await make().takeCall("machines/get-all", "interactive")).verdict).toBe("ok");
  });

  it("two calls side by side sign in once", async () => {
    const { limited } = memoryStore({ now: () => 1000, state: noCalls(), save: () => undefined });
    expect((await limited.acquireToken("a")).verdict).toBe("renew");
    expect((await limited.acquireToken("b")).verdict).toBe("wait");
    await limited.saveToken("a", "jwt");
    expect(await limited.acquireToken("b")).toEqual({ verdict: "use", jwt: "jwt" });
    expect((await limited.acquireToken("b", "jwt")).verdict).toBe("renew");
  });
});

describe("what goes into git", () => {
  const planted = {
    name: "Omar Zed",
    phone: "+970591234567",
    email: "omar.zed@mail.example",
    id: "5b1f7f0e-7a10-4b7e-9c1d-0123456789ab",
  };

  it("holds no name, phone, email, id or token, wherever ggLeap puts it", async () => {
    const test = createTestWorld({ answers: Array.from({ length: 30 }, () => "yes") });
    try {
      await test.control("booking", {
        booking: {
          Name: planted.name,
          GuestName: planted.name,
          BookerPhone: planted.phone,
          BookerEmail: planted.email,
          AdditionalInfo: `Call ${planted.name} on ${planted.phone}`,
          Start: new Date(Date.now() + 2 * 86_400_000 + 40 * 3_600_000).toISOString(),
          Duration: 60,
          Machines: [fakeIds.machine(9)],
        },
      });
      // ggLeap may add fields at any time, and put a name in a sentence or in a key.
      test.onAnswer((_path, body) => ({
        ...(body as object),
        NewField: planted.name,
        [planted.name]: 5,
        [planted.id]: planted.name,
        Notes: planted.name,
        PaginationToken: null,
        Message: `The user ${planted.name} (${planted.phone}, ${planted.email}) has a booking`,
        Nested: {
          Somebody: { Contact: planted.phone, Uuid: planted.id, "omar zed": [planted.email] },
        },
        Token: TOKEN,
      }));
      for (const spike of spikes) await runSpike(test.world, spike, { pc: "PC 05" });

      const clean = test.read("clean");
      expect(clean.length).toBeGreaterThan(10_000);
      expect(clean).toContain("The user [word] [word] ([word], [word]) has a booking");
      for (const secret of [
        TOKEN,
        "Omar",
        "Zed",
        "omar",
        "970591234567",
        "mail.example",
        planted.id,
        fakeIds.testUser,
        "+1202555010",
        "Example",
        "eyJ",
      ]) {
        expect(clean, secret).not.toContain(secret);
      }
      // Not even the raw files or the screen hold the token.
      expect(test.read("raw")).toContain(planted.name);
      for (const place of [test.read("raw"), test.read("state"), test.printed.join("\n")]) {
        expect(place).not.toContain(TOKEN);
        expect(place).not.toContain("eyJ");
      }
    } finally {
      test.remove();
    }
  }, 30_000);

  it("holds no phone that comes as a number, and no name in a reason", async () => {
    const recorded = {
      endpoint: "users/user-details" as const,
      step: "x",
      ms: 1,
      status: 200,
      headers: {},
      request: {},
      response: { User: { Phone: 970591234567, Username: 12345, Balance: 5, Birthdate: 19900101 } },
    };
    const clean = JSON.stringify(new Cleaner().clean(recorded));
    expect(clean).not.toMatch(/970591234567|12345|19900101/);
    expect(clean).toContain('"Balance":5');
    expect(plainName("NoShow")).toBe("NoShow");
    expect(plainName("Omar Zed called")).not.toMatch(/Omar|Zed/);

    const test = createTestWorld({ answers: Array.from({ length: 30 }, () => "yes") });
    try {
      test.onAnswer((path, body) => {
        const { Booking } = body as { Booking?: object };
        return path === "bookings/get-booking" && Booking
          ? { Booking: { ...Booking, Deleted: true, DeleteReason: "Omar Zed called" } }
          : body;
      });
      const s11 = spikes.filter(({ name }) => name === "S11");
      for (const spike of s11) await runSpike(test.world, spike, { pc: "PC 05" });
      expect(test.read("clean")).toContain("deleted by ggLeap");
      expect(test.read("clean")).not.toMatch(/Omar|Zed/);
    } finally {
      test.remove();
    }
  });

  it("holds nothing that a person typed, only our own choices and numbers", async () => {
    const typed = "Omar Zed was here";
    // The first try at each question is free text, the later ones a number that fits.
    let last = "";
    const test = createTestWorld({ answers: [] });
    const world = { ...test.world };
    world.ask = {
      isTerminal: true,
      async question(text) {
        if (text.startsWith('Type "yes"')) return "yes";
        const isAgain = text === last;
        last = text;
        return isAgain ? "1" : typed;
      },
    };
    try {
      for (const spike of spikes) await runSpike(world, spike, { pc: "PC 05", console: "PS5 2" });
      // A name on the command line comes back in the sentence that says why it stopped.
      const s1 = spikes.filter(({ name }) => name === "S1");
      for (const spike of s1) await runSpike(world, spike, { pc: typed });
      expect(test.printed.join("\n")).toContain(`called "${typed}"`);

      const clean = test.read("clean");
      expect(clean).not.toMatch(/omar|zed/i);
      expect(clean).toContain("see your private notes");
      expect(clean).toContain("(typed) before the start");
      expect(clean).toContain("(typed) 1");
      expect(test.read("raw")).toContain(typed);
    } finally {
      test.remove();
    }
  }, 30_000);

  it("lists where an answer does not fit our schemas, without the value", async () => {
    const test = createTestWorld({ answers: null });
    try {
      test.onAnswer((path, body) => {
        if (path !== "machines/get-all") return body;
        const { Machines } = body as { Machines: object[] };
        const changed = Machines.map((machine) => ({ ...machine, Name: 5, State: "Sleeping" }));
        return { Machines: changed };
      });
      expect(await runContract(test.world)).toBe(false);
      const text = test.printed.join("\n");
      expect(text).toContain("machines/get-all: Machines.#.Name: ");
      expect(text).toContain("machines/get-all: State: a value we do not know: Sleeping");
      expect(text.match(/Machines\.#\.Name/g)).toHaveLength(1);
      expect(test.writes()).toEqual([]);
    } finally {
      test.remove();
    }
  });

  it("names the fields that ggLeap complained about", () => {
    const error = { kind: "validation" as const, message: "ggLeap answered 400", status: 400 };
    expect(explain({ ...error, fields: ["TimeFrameType"] })).toBe(
      "ggLeap answered 400. TimeFrameType",
    );
  });

  it("the contract check only reads, and is happy with the fake", async () => {
    const test = createTestWorld();
    try {
      expect(await runContract(test.world)).toBe(true);
      expect(test.writes()).toEqual([]);
      expect(test.read("clean") + test.read("raw")).toBe("");
    } finally {
      test.remove();
    }
  });
});

it("reads the form of a discount from the prices", () => {
  expect(discountForm(20, 19, 5)).toMatch(/^percent/);
  expect(discountForm(20, 19, 0.05)).toMatch(/fraction/);
  expect(discountForm(20, 12, 5)).toMatch(/neither/);
  expect(discountForm(0, 0, 5)).toBeNull();
});

it("finds a percentile", () => {
  expect(percentile([5, 1, 4, 2, 3], 0.5)).toBe(3);
  expect(percentile([5, 1, 4, 2, 3], 1)).toBe(5);
  expect(percentile([], 0.5)).toBe(0);
});
