// @vitest-environment node
// The real center as it is today: 4 PCs, no console, and perhaps no `glitch_test` yet.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runContract } from "./contract";
import { stillThere } from "./look";
import { runCleanUp, runSpike } from "./run";
import { setUp } from "./setup";
import { spikes } from "./spikes";
import { createTestWorld, type TestWorld } from "./testing";

let test: TestWorld;
beforeEach(() => {
  test = createTestWorld({ answers: Array.from({ length: 40 }, () => "yes") });
  test.onAnswer((path, body) => {
    if (path === "machines/get-all") {
      return { Machines: (body as { Machines: object[] }).Machines.slice(0, 4) };
    }
    return path === "consoles/get-all" ? { Devices: [] } : body;
  });
});
afterEach(() => test.remove());

const spike = (name: string) => {
  const found = spikes.find((item) => item.name === name);
  if (!found) throw new Error(name);
  return found;
};
const nobody = "nobody_here";
const said = () => test.printed.join("\n");

describe("a center with 4 PCs and no console", () => {
  it.each(["S1", "S2", "S5", "S6", "S7", "S8", "S9", "S10", "S11"])("%s runs", async (name) => {
    const isFine = await runSpike(test.world, spike(name), { pc: "PC 04", minutes: 1 });
    expect(said()).not.toMatch(/STOPPED|NOT CLEANED/);
    expect(isFine).toBe(true);
  });

  it.each(["S3", "S4"])("%s says that it needs a console, and changes nothing", async (name) => {
    const answer = runSpike(test.world, spike(name), {});
    expect(await answer.catch((error: Error) => error.message)).not.toBe(true);
    expect(said()).toContain("There is no free console");
    expect(test.writes()).toEqual([]);
  });

  it("the contract check finds no differences", async () => {
    expect(await runContract(test.world)).toBe(true);
  });
});

describe("a username that nobody has", () => {
  it.each(["S3", "S4", "S7", "S10", "S11"])("%s says what to make first", async (name) => {
    expect(await runSpike(test.world, spike(name), { customer: nobody })).toBe(false);
    expect(said()).toContain(`There is no customer "${nobody}". Make one in the ggLeap admin`);
    expect(test.writes()).toEqual([]);
  });

  it("the contract check says so too", async () => {
    await expect(runContract(test.world, nobody)).rejects.toThrow(/There is no customer/);
  });

  it("S9 reports what ggLeap answered", async () => {
    await runSpike(test.world, spike("S9"), {});
    expect(said()).toMatch(/user-details of an unknown customer.*ggLeap answered 400/);
  });

  it("the clean-up takes it as gone when the customer was never made", async () => {
    test.onCall(({ path }) => {
      if (path === "users/create") throw new TypeError("fetch failed");
    });
    await runSpike(test.world, spike("S9"), {});
    await test.world.time.sleep(10 * 60_000);
    test.printed.length = 0;
    expect(await runCleanUp(test.again(["yes"]))).toBe(true);
    expect(said()).toContain("Everything is cleaned up.");
    expect(said()).not.toContain("by hand");
  });

  it("nothing is left of it when a person asks", async () => {
    const { calls, journal } = await setUp(test.world, null);
    const entry = {
      kind: "customer" as const,
      key: "k",
      isClear: true,
      spike: "S9",
      at: new Date().toISOString(),
      username: nobody,
      id: null,
    };
    expect(await stillThere(calls, journal, entry)).toBeNull();
  });
});
