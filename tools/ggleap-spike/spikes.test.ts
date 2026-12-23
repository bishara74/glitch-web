// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { fakeIds } from "../fake-ggleap/seed";
import type { Spike } from "./kit";
import { runCleanUp, runSpike } from "./run";
import { spikes } from "./spikes";
import { createTestWorld, TOKEN, type TestWorld } from "./testing";

const worlds: TestWorld[] = [];
function create(...args: Parameters<typeof createTestWorld>): TestWorld {
  const world = createTestWorld(...args);
  worlds.push(world);
  return world;
}
afterEach(() => {
  for (const world of worlds.splice(0)) world.remove();
});

const spike = (name: string): Spike => {
  const found = spikes.find((item) => item.name === name);
  if (!found) throw new Error(name);
  return found;
};
const yes = () => Array.from({ length: 30 }, () => "yes");
const options = { pc: "PC 05", console: "PS5 2" };
const writing = ["S1", "S3", "S4", "S7", "S8", "S9", "S10", "S11"];

/** What the center looks like, without the staff's own booking. */
async function leftovers(test: TestWorld) {
  const Bookings: { Name: string; Deleted: boolean; FinishedAt: string | null }[] = [];
  for (let day = -1; day < 6; day += 2) {
    const date = new Date(test.world.time.now() + day * 86_400_000).toISOString().slice(0, 10);
    const page = await test.look("bookings/get-bookings", `?Days=2&Date=${date}`);
    Bookings.push(...(page.Bookings as typeof Bookings));
  }
  const user = (await test.look("users/user-details", "?Username=glitch_test")).User as {
    Balance: number;
    GroupUuid: string;
  };
  const first = await test.look("users/summaries");
  const second = await test.look("users/summaries", "?PaginationToken=page-from-5");
  const names = [first, second].flatMap(({ Users }) => Users as { Username: string }[]);
  const { Devices } = await test.look("consoles/get-all");
  return {
    bookings: Bookings.filter((b) => b.Name !== "STAFF TEST" && !b.Deleted && !b.FinishedAt).length,
    balance: user.Balance,
    group: user.GroupUuid,
    customers: names.filter(({ Username }) => /spike/.test(Username)).length,
    onConsoles: (Devices as { Users: string[] }[]).flatMap(({ Users }) => Users).length,
  };
}
const nothing = {
  bookings: 0,
  balance: 0,
  group: fakeIds.group(1),
  customers: 0,
  onConsoles: 0,
};

describe.each(spikes.map(({ name }) => name))("%s", (name) => {
  it("runs to the end and leaves nothing behind", async () => {
    const test = create({ answers: yes() });
    const isFine = await runSpike(test.world, spike(name), options);
    expect(test.printed.filter((line) => /STOPPED|NOT CLEANED/.test(line))).toEqual([]);
    expect(isFine).toBe(true);
    expect(await leftovers(test)).toEqual(nothing);
    expect(test.read("clean")).toContain('"cleanedUp": true');
    expect(test.read("clean")).toContain('"differencesFromSchemas": []');
  });

  it("changes nothing without a yes", async () => {
    // Every other question gets an answer too, but never "yes".
    const test = create({ answers: Array.from({ length: 30 }, () => "y") });
    await runSpike(test.world, spike(name), options);
    expect(test.writes()).toEqual([]);
  });

  it("changes nothing at the real ggLeap when nobody can answer", async () => {
    const test = create();
    const isFine = await runSpike(test.world, spike(name), options);
    expect(test.writes()).toEqual([]);
    if (writing.includes(name)) expect(isFine).toBe(false);
  });
});

it("asks S10 and S9 a second time before the second risk", async () => {
  const money = create({ answers: ["yes", "no"] });
  await runSpike(money.world, spike("S10"), options);
  expect(money.sent.filter(({ path }) => path === "users/add-balance")).toHaveLength(1);
  expect(await leftovers(money)).toEqual(nothing);

  const customer = create({ answers: ["", "", "yes", "no"] });
  await runSpike(customer.world, spike("S9"), options);
  expect(customer.sent.filter(({ path }) => path === "users/reset-password")).toEqual([]);
  expect(await leftovers(customer)).toEqual(nothing);
});

describe("a crash in the middle", () => {
  it.each([
    ["S1", "bookings/create", 2],
    ["S3", "consoles/user-action", 1],
    ["S7", "user-groups/apply-free-group", 1],
    ["S9", "users/create", 1],
    ["S10", "users/add-balance", 2],
  ])("of %s, after %s number %i, is cleaned up later", async (name, path, count) => {
    const test = create({ answers: yes() });
    // The computer dies with the write out: the run hangs for ever, and no clean-up starts.
    const died = new Promise<void>((resolve) => {
      let seen = 0;
      let isDead = false;
      test.onCall((call) => {
        if (isDead) return new Promise(() => undefined);
        if (call.path === path) seen += 1;
        if (seen < count) return;
        isDead = true;
        // The write itself still lands.
        setTimeout(resolve, 50);
      });
    });
    void runSpike(test.world, spike(name), options);
    await died;
    test.onCall(() => undefined);
    expect(await leftovers(test)).not.toEqual(nothing);

    const refused = test.again(yes());
    expect(await runSpike(refused, spike(name), options).catch((e: Error) => e.message)).toMatch(
      /pnpm spike cleanup/,
    );
    const noYes = test.writes().length;
    expect(await runCleanUp(test.again(["no"]))).toBe(false);
    expect(test.writes()).toHaveLength(noYes);
    expect(await runCleanUp(test.again(["yes"]))).toBe(true);
    expect(await leftovers(test)).toEqual(nothing);
    expect(await runCleanUp(test.again([]))).toBe(true);
  });
});

it("Ctrl+C cleans up at once", async () => {
  const test = create({ answers: yes() });
  test.onCall(({ path }) => {
    if (path === "bookings/get-booking") test.stop();
  });
  expect(await runSpike(test.world, spike("S1"), options)).toBe(false);
  expect(await leftovers(test)).toEqual(nothing);
});

describe("a lost answer", () => {
  it.each([
    ["S1", "bookings/create"],
    ["S4", "consoles/user-action"],
    ["S7", "user-groups/apply-free-group"],
    ["S9", "users/create"],
    ["S9", "users/delete"],
    ["S10", "users/add-balance"],
    ["S10", "transactions/refund"],
    ["S8", "bookings/delete"],
  ])("in %s to %s leaves nothing behind", async (name, endpoint) => {
    const test = create({ answers: yes() });
    await test.control("drop-response", { endpoint, count: 1 });
    await runSpike(test.world, spike(name), options);
    expect(await leftovers(test)).toEqual(nothing);
    expect(test.printed.join("\n")).not.toContain("NOT CLEANED UP");
    expect(test.read("clean")).not.toContain(TOKEN);
  });
});

describe("a write that lands after its answer was given up", () => {
  it.each([
    ["S1", "bookings/create"],
    ["S3", "consoles/user-action"],
    ["S4", "consoles/user-action"],
    ["S7", "user-groups/apply-free-group"],
    ["S9", "users/create"],
    ["S10", "users/add-balance"],
  ])("in %s to %s leaves nothing behind", async (name, path) => {
    for (const ms of [1000, 4000, 25_000]) {
      const test = create({ answers: yes() });
      test.landLate(path, ms);
      await runSpike(test.world, spike(name), options);
      // Also when the clean-up did not wait at all, the late call must land before we look.
      await test.world.time.sleep(60_000);
      expect(test.landed()).toBe(1);
      expect(await leftovers(test), `${ms} ms`).toEqual(nothing);
      expect(test.printed.join("\n")).not.toContain("NOT CLEANED UP");
    }
  });
});

describe("money that the clean-up is not sure of", () => {
  const amounts = (test: TestWorld) =>
    test.sent.filter(({ path }) => path === "transactions/refund");

  it("stays on the list when one of two refunds fails, and goes with the next clean-up", async () => {
    const test = create({ answers: yes() });
    await test.control("fail", { endpoint: "transactions/refund", status: 503, count: 1 });
    expect(await runSpike(test.world, spike("S10"), options)).toBe(false);
    expect((await leftovers(test)).balance).toBe(1);
    expect(test.printed.join("\n")).toMatch(
      /NOT CLEANED UP[\s\S]*top-up of 1 ILS that is not refunded/,
    );
    expect(test.printed.join("\n")).not.toContain("Everything this script made is gone");
    expect(await runCleanUp(test.again(["yes"]))).toBe(true);
    expect(await leftovers(test)).toEqual(nothing);
    // The failed one was sent again with the same id, so it could not count twice.
    expect(amounts(test)).toHaveLength(3);
  });

  it("is refunded also when the customer spent it between a crash and the clean-up", async () => {
    const test = create({ answers: yes() });
    let hasCrashed = false;
    test.onCall(({ path }) => {
      if (hasCrashed) return new Promise(() => undefined);
      if (path === "users/add-balance") hasCrashed = true;
    });
    void runSpike(test.world, spike("S10"), options);
    while (!hasCrashed) await new Promise((resolve) => setTimeout(resolve, 5));
    await new Promise((resolve) => setTimeout(resolve, 50));
    test.onCall(() => undefined);
    test.onAnswer((path, body) => {
      const { User } = body as { User?: { Balance: number } };
      return path === "users/user-details" && User
        ? { User: { ...User, Balance: User.Balance - 1 } }
        : body;
    });
    expect(await runCleanUp(test.again(["yes"]))).toBe(true);
    expect((await leftovers(test)).balance).toBe(0);
    expect(amounts(test)).toHaveLength(1);
  });

  it("is not called refunded when the refund failed and the customer spent as much", async () => {
    const test = create({ answers: ["yes", "no"] });
    await test.control("fail", { endpoint: "transactions/refund", status: 503, count: 1 });
    test.onAnswer((path, body) => {
      const { User } = body as { User?: { Balance: number } };
      return path === "users/user-details" && User && amounts(test).length > 0
        ? { User: { ...User, Balance: User.Balance - 1 } }
        : body;
    });
    expect(await runSpike(test.world, spike("S10"), options)).toBe(false);
    expect(test.printed.join("\n")).toContain("NOT CLEANED UP");
  });

  it("does not refund a top-up that somebody else made later", async () => {
    const test = create({ answers: ["yes", "no"] });
    test.onAnswer((path, body) => {
      if (path !== "transactions/history" || !test.sent.some((c) => c.path === "users/add-balance"))
        return body;
      const { Transactions } = body as { Transactions: { Details: { DateTime: string } }[] };
      const later = (at: string) => new Date(Date.parse(at) + 3_600_000).toISOString();
      return {
        Transactions: Transactions.map((sale) => ({
          ...sale,
          Details: { ...sale.Details, DateTime: later(sale.Details.DateTime) },
        })),
        PaginationToken: null,
      };
    });
    expect(await runSpike(test.world, spike("S10"), options)).toBe(false);
    expect(amounts(test)).toHaveLength(0);
  });

  it("is never called clean when the sale does not show, until a person says so", async () => {
    const test = create({ answers: yes() });
    test.onAnswer((path, body) =>
      path === "transactions/history" ? { Transactions: [], PaginationToken: null } : body,
    );
    expect(await runSpike(test.world, spike("S10"), options)).toBe(false);
    expect(test.printed.join("\n")).toContain("The balance before this top-up was 0 ILS");
    expect(await runCleanUp(test.again(["yes", "", ""]))).toBe(false);
    expect(test.printed.join("\n")).not.toContain("Everything is cleaned up");
    expect(await runCleanUp(test.again(["yes", "done", "done"]))).toBe(true);
    expect(await runCleanUp(test.again([]))).toBe(true);
  });

  it("is clean when ggLeap pays a repeat only once", async () => {
    const test = create({ answers: yes() });
    await test.control("replay", { endpoint: "users/add-balance", on: true });
    expect(await runSpike(test.world, spike("S10"), options)).toBe(true);
    expect(await leftovers(test)).toEqual(nothing);
    expect(test.read("clean")).toContain("so a repeat is SAFE");
  });
});

it("has every change in the journal before it goes out", async () => {
  const kinds: Record<string, string> = {
    "bookings/create": "booking",
    "users/create": "customer",
    "users/add-balance": "top-up",
    "user-groups/apply-free-group": "group",
    "consoles/user-action": "console-login",
  };
  const seen = new Set<string>();
  for (const name of writing) {
    const test = create({ answers: yes() });
    test.onCall(({ path }) => {
      const kind = kinds[path];
      if (!kind || seen.has(path)) return;
      seen.add(path);
      expect(test.read("state"), path).toContain(`"kind": "${kind}"`);
    });
    expect(await runSpike(test.world, spike(name), options), test.printed.join("\n")).toBe(true);
  }
  expect([...seen].sort()).toEqual(Object.keys(kinds).sort());
});

it("names every change before the yes", async () => {
  const wanted: [string, RegExp][] = [
    ["S1", /from 60 to 90 minutes/],
    ["S11", /end the booking \(bookings\/finish\)/],
  ];
  for (const [name, text] of wanted) {
    const test = create({ answers: ["no"] });
    await runSpike(test.world, spike(name), options);
    const asked = test.printed.findIndex((line) => line.startsWith('Type "yes"'));
    expect(test.printed.slice(0, asked).join("\n")).toMatch(text);
  }
});

it("S11 books nothing when the yes comes too late for the start", async () => {
  const test = create({ answers: [] });
  const world = { ...test.world };
  world.ask = {
    isTerminal: true,
    async question() {
      await test.world.time.sleep(12 * 60_000);
      return "yes";
    },
  };
  expect(await runSpike(world, spike("S11"), options)).toBe(false);
  expect(test.writes()).toEqual([]);
  expect(test.printed.join("\n")).toContain("too late now for a start");
});

it("S8 says at the end what to delete by hand when it stops halfway", async () => {
  const test = create({ answers: [] });
  const world = { ...test.world };
  world.ask = {
    isTerminal: true,
    async question(text) {
      if (text.includes("STAFF TEST")) test.stop();
      return "yes";
    },
  };
  await runSpike(world, spike("S8"), options);
  expect(test.printed.slice(-3).join("\n")).toMatch(/DO THIS BY HAND: .*STAFF TEST/);
});

it("S10 does not take an unreadable history for an answer", async () => {
  const test = create({ answers: ["yes", "no"] });
  let paid = false;
  test.onAnswer((path, body) => {
    if (path === "users/user-details" && test.sent.some((c) => c.path === "users/add-balance"))
      paid = true;
    return path === "transactions/history" && paid ? { Transactions: "?" } : body;
  });
  await runSpike(test.world, spike("S10"), options);
  expect(test.read("clean")).not.toContain("NOT THERE");
  expect(test.printed.join("\n")).toContain("NOT ANSWERED. The history could not be read");
});

describe("S2", () => {
  it("stops at the first answer that is neither yes nor too many", async () => {
    const test = create({ answers: ["20", "10000"] });
    let reads = 0;
    test.onCall(async ({ path }) => {
      if (path !== "consoles/get-all") return;
      reads += 1;
      if (reads === 3) await test.control("fail", { endpoint: path, status: 503, count: 99 });
    });
    await runSpike(test.world, spike("S2"), options);
    expect(reads).toBe(3);
    expect(test.printed.join("\n")).toContain("Stopped after 3 reads: status 503");
  });

  it("runs to the end on a plan with more calls a minute", async () => {
    const test = create({ answers: ["50", "30000"] });
    await test.control("limits", { perMinute: 50 });
    expect(await runSpike(test.world, spike("S2"), options)).toBe(true);
    const text = test.printed.join("\n");
    expect(text).toContain("25 of 25 answered");
    expect(text).toContain("Customers on the first page: 5");
  });
});

it("a stopped run keeps the better result from before", async () => {
  const test = create({ answers: yes() });
  await runSpike(test.world, spike("S1"), options);
  const before = test.read("clean");
  expect(await runSpike(test.again(["no"]), spike("S1"), options)).toBe(false);
  expect(test.read("clean")).toBe(before);
  expect(test.printed.join("\n")).toContain("the earlier result was kept");
  expect(await runSpike(test.again(yes()), spike("S1"), options)).toBe(true);
  expect(test.read("clean")).not.toBe(before);
});

it("refunds both top-ups when ggLeap goes on calling a refunded sale paid", async () => {
  const test = create({ answers: yes() });
  test.onAnswer((path, body) => {
    if (path !== "transactions/history") return body;
    const { Transactions } = body as { Transactions: object[] };
    return { Transactions: Transactions.map((sale) => ({ ...sale, Status: "Paid" })) };
  });
  expect(await runSpike(test.world, spike("S10"), options)).toBe(true);
  expect(await leftovers(test)).toEqual(nothing);
});

it("says what a person has to do when the clean-up fails, and can try again", async () => {
  const test = create({ answers: yes() });
  await test.control("fail", { endpoint: "bookings/delete", status: 503, count: 50 });
  expect(await runSpike(test.world, spike("S8"), options)).toBe(false);
  expect(test.printed.join("\n")).toMatch(
    /NOT CLEANED UP[\s\S]*Delete the booking "glitch-spike-s8-/,
  );
  await test.control("fail", { endpoint: "coins/balance", status: 503, count: 1 });
  expect(await runCleanUp(test.again(["yes"]))).toBe(true);
  expect(await leftovers(test)).toEqual(nothing);
});

it("touches only what it made", async () => {
  const test = create({ answers: yes() });
  const start = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 2 * 86_400_000);
  const Booking = { Start: start.toISOString(), Duration: 60, Machines: [fakeIds.machine(5)] };
  // Somebody else's booking, with a name like ours.
  await test.control("booking", { booking: { ...Booking, Name: "glitch-spike-s1-00000000" } });
  await runSpike(test.world, spike("S1"), options);
  const ids = new Set(test.writes().map(({ body }) => body.BookingUuid));
  const list = await test.look(
    "bookings/get-bookings",
    `?Days=2&Date=${Booking.Start.slice(0, 10)}`,
  );
  const theirs = (list.Bookings as { Name: string; BookingUuid: string; Deleted: boolean }[]).find(
    ({ Name }) => Name === "glitch-spike-s1-00000000",
  );
  expect(theirs?.Deleted).toBe(false);
  expect(ids.has(theirs?.BookingUuid)).toBe(false);
});
