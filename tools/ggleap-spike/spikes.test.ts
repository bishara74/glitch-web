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
  // S6 exercises the full hour of simulated polling, including recording every response.
  const timeout = name === "S6" ? 60_000 : 5_000;
  it("runs to the end and leaves nothing behind", { timeout }, async () => {
    const test = create({ answers: yes() });
    const isFine = await runSpike(test.world, spike(name), options);
    expect(test.printed.filter((line) => /STOPPED|NOT CLEANED/.test(line))).toEqual([]);
    expect(isFine).toBe(true);
    expect(await leftovers(test)).toEqual(nothing);
    expect(test.read("clean")).toContain('"cleanedUp": true');
    expect(test.read("clean")).toContain('"differencesFromSchemas": []');
  });

  it("changes nothing without a yes", { timeout }, async () => {
    // Every other question gets an answer too, but never "yes".
    const test = create({ answers: Array.from({ length: 30 }, () => "y") });
    await runSpike(test.world, spike(name), options);
    expect(test.writes()).toEqual([]);
  });

  it("changes nothing at the real ggLeap when nobody can answer", { timeout }, async () => {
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
    // A call that was still on its way may land for 10 minutes.
    await test.world.time.sleep(TEN_MINUTES);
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

const TEN_MINUTES = 600_000;
const waitText =
  "Nothing is there now, but it may still arrive. Run `pnpm spike cleanup` in 10 minutes";
const text = (test: TestWorld) => test.printed.join("\n");

/** Staff at the counter: 1 ILS for the test customer. */
const staffTopUp = (test: TestWorld) =>
  test.look("users/add-balance", "", {
    Uuid: fakeIds.testUser,
    Amount: 1,
    PaymentMethod: "Cash",
    EmployeeUuid: fakeIds.employee,
  });

type Sold = {
  TransactionUuid: string;
  Type: string;
  Status: string;
  Items: Record<string, object>;
};
/** What the developer does in the admin: refunds every top-up that is still paid. */
async function refundByHand(test: TestWorld): Promise<void> {
  const { Transactions } = await test.look("transactions/history", "?Limit=50");
  for (const { TransactionUuid, Type, Status, Items } of Transactions as Sold[]) {
    if (Type !== "Sale" || Status !== "Paid") continue;
    const Cart = Object.fromEntries(Object.keys(Items).map((key) => [key, 1]));
    await test.look("transactions/refund", "", { TransactionUuid, Cart, PartialRefundAmounts: {} });
  }
}

describe("a write that lands after the clean-up", () => {
  it.each([
    ["S1", "bookings/create"],
    ["S3", "consoles/user-action"],
    ["S7", "user-groups/apply-free-group"],
    ["S9", "users/create"],
    ["S10", "users/add-balance"],
  ])("in %s to %s stays on the list for 10 minutes", async (name, path) => {
    for (const ms of [35_000, 120_000]) {
      const test = create({ answers: yes() });
      test.landLate(path, ms);
      expect(await runSpike(test.world, spike(name), options)).toBe(false);
      expect(text(test)).toContain(waitText);
      expect(text(test)).not.toContain("made is gone");
      expect(test.read("clean")).toContain('"cleanedUp": false');

      await test.world.time.sleep(ms); // While its sign-in still counts.
      expect(test.landed()).toBe(1);
      await test.world.time.sleep(TEN_MINUTES);
      expect(await leftovers(test)).not.toEqual(nothing);
      const world = test.again([]);
      world.ask.question = async (asked) => {
        if (asked.startsWith("Type")) return "yes";
        await refundByHand(test); // Only S10 asks.
        return "done";
      };
      expect(await runCleanUp(world)).toBe(true);
      expect(await leftovers(test), `${ms} ms`).toEqual(nothing);
    }
  });

  it("is kept before 10 minutes and dropped without a question after them", async () => {
    for (const [name, path] of [
      ["S1", "bookings/create"],
      ["S3", "consoles/user-action"],
      ["S7", "user-groups/apply-free-group"],
      ["S9", "users/create"],
      ["S10", "users/add-balance"],
    ] as const) {
      const test = create({ answers: yes() });
      test.landLate(path, 10 * TEN_MINUTES);
      expect(await runSpike(test.world, spike(name), options)).toBe(false);
      // A person cannot say either that it will not arrive.
      expect(await runCleanUp(test.again(["yes", "done", "done"])), name).toBe(false);
      expect(text(test)).not.toContain("Everything is cleaned up");
      await test.world.time.sleep(TEN_MINUTES);
      expect(await runCleanUp(test.again(["yes"])), name).toBe(true);
    }
  });
});

describe("a top-up by staff at the same time", () => {
  const refunds = (test: TestWorld) =>
    test.sent.filter(({ path }) => path === "transactions/refund");

  it("just before ours: a person decides, with the time and amount of both", async () => {
    const test = create({ answers: ["yes", "no"] });
    test.onCall(async ({ path }) => {
      if (path === "users/add-balance") await staffTopUp(test);
    });
    expect(await runSpike(test.world, spike("S10"), options)).toBe(false);
    expect(await runCleanUp(test.again(["yes", ""]))).toBe(false);
    expect(refunds(test)).toEqual([]);
    expect(text(test)).toMatch(
      /These fit, and staff may have made some of them: 1 ILS on [^;]+, \d\d:\d\d; 1 ILS on [^;]+, \d\d:\d\d/,
    );
    expect((await leftovers(test)).balance).toBe(2);
  });

  it("only one sale: it is most likely ours, also when ggLeap's answer got lost", async () => {
    const test = create({ answers: ["yes", "no"] });
    await test.control("drop-response", { endpoint: "users/add-balance", count: 1 });
    expect(await runSpike(test.world, spike("S10"), options)).toBe(false);
    await test.world.time.sleep(TEN_MINUTES);
    expect(await runCleanUp(test.again(["yes", ""]))).toBe(false);
    expect(text(test)).toMatch(
      /This one fits, and is most likely ours: 1 ILS on [^;]+, \d\d:\d\d\./,
    );
    expect(text(test)).toContain(
      "Refund the one made at about the time we sent ours, unless staff",
    );
    expect(text(test)).not.toContain("These fit");
  });

  it("while ours never landed: a person decides", async () => {
    const test = create({ answers: ["yes", "no"] });
    test.landLate("users/add-balance", 100 * TEN_MINUTES);
    expect(await runSpike(test.world, spike("S10"), options)).toBe(false);
    await staffTopUp(test);
    expect(await runCleanUp(test.again(["yes", "done", "done"]))).toBe(false);
    await test.world.time.sleep(TEN_MINUTES);
    expect(await runCleanUp(test.again(["yes", ""]))).toBe(false);
    expect(refunds(test)).toEqual([]);
    expect((await leftovers(test)).balance).toBe(1);
  });
});

describe("the word done", () => {
  /** Two top-ups that ggLeap refuses to refund. */
  async function stuck() {
    const test = create({ answers: yes() });
    test.onCall(async ({ path: endpoint }) => {
      if (endpoint === "transactions/refund")
        await test.control("fail", { endpoint, status: 503, count: 1 });
    });
    expect(await runSpike(test.world, spike("S10"), options)).toBe(false);
    test.printed.length = 0;
    return test;
  }
  const asked = (test: TestWorld) => test.printed.filter((line) => line.includes("type `done`"));

  it("is asked for once each, with a number, the customer and the steps in order", async () => {
    const test = await stuck();
    expect(await runCleanUp(test.again(["yes"]))).toBe(false);
    expect(asked(test)).toHaveLength(2);
    expect(asked(test)[0]).toMatch(
      /1 of 2[\s\S]*1\. Open the sales of glitch_test[\s\S]*2\. Refund it if[\s\S]*3\. Come back and type `done`/,
    );
    expect(asked(test)[1]).toContain("2 of 2");
  });

  it("is not the word yes", async () => {
    const test = await stuck();
    expect(await runCleanUp(test.again(yes()))).toBe(false);
    expect(asked(test)).toHaveLength(2);
    expect(text(test)).not.toContain("still shows");
  });

  it("counts only the second time while ggLeap still shows the sale as paid", async () => {
    const test = await stuck();
    expect(await runCleanUp(test.again(["yes", "done", "", "done", ""]))).toBe(false);
    expect(text(test)).toMatch(/still shows as paid, and not refunded: 1 ILS on/);
    expect(await runCleanUp(test.again(["yes", "done", "done", "done", "done"]))).toBe(true);
  });

  it("is checked for a booking, a customer and a console too", async () => {
    for (const [name, endpoint, shown] of [
      ["S8", "bookings/delete", 'still shows the booking "glitch-spike-s8-'],
      ["S9", "users/delete", 'still shows the customer "glitch_spike_'],
      ["S3", "consoles/user-action", "still shows the test customer on the test console"],
    ] as const) {
      const test = create({ answers: yes() });
      let isBroken = false;
      test.onCall(async ({ path, body }) => {
        if (path !== endpoint || body.Action === "Login" || isBroken) return;
        isBroken = true;
        await test.control("fail", { endpoint, status: 503, count: 99 });
      });
      expect(await runSpike(test.world, spike(name), options), name).toBe(false);
      expect(await runCleanUp(test.again(["yes", "done"])), name).toBe(false);
      expect(text(test)).toContain(shown);
    }
  });

  it("is not offered when ggLeap cannot be read", async () => {
    const test = await stuck();
    test.onCall(() => {
      throw new TypeError("fetch failed");
    });
    expect(await runCleanUp(test.again(["yes", "done", "done", "done", "done"]))).toBe(false);
    expect(asked(test)).toEqual([]);
    expect(text(test)).toContain("ggLeap could not be reached. Run this again later.");
    expect(test.read("state")).toContain('"kind": "top-up"');
  });

  it("does not count when ggLeap goes away before the check", async () => {
    const test = await stuck();
    const world = test.again([]);
    world.ask.question = async (question) => {
      if (question.startsWith("Type")) return "yes";
      test.onCall(() => {
        throw new TypeError("fetch failed");
      });
      return "done";
    };
    expect(await runCleanUp(world)).toBe(false);
    expect(test.read("state").match(/"kind": "top-up"/g)).toHaveLength(2);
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
    let isPaid = false;
    test.onCall(({ path }) => {
      if (isPaid) hasCrashed = true; // At the first call after ggLeap's yes.
      if (hasCrashed) return new Promise(() => undefined);
      if (path === "users/add-balance") isPaid = true;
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
  const seen = new Map<string, boolean>();
  for (const name of writing) {
    const test = create({ answers: yes() });
    test.onCall(({ path }) => {
      const kind = kinds[path];
      if (!kind || seen.has(path)) return;
      // Checked after the run: an error in here would look like a lost connection.
      seen.set(path, test.read("state").includes(`"kind": "${kind}"`));
    });
    expect(await runSpike(test.world, spike(name), options), test.printed.join("\n")).toBe(true);
  }
  expect(Object.fromEntries(seen)).toEqual(
    Object.fromEntries(Object.keys(kinds).map((path) => [path, true])),
  );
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
