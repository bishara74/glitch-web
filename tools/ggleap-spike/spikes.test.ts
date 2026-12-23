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
