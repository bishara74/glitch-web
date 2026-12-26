// @vitest-environment node
import { describe, expect, it } from "vitest";
import { errorResponseSchema } from "../../src/server/ggleap/schemas";
import { fakeIds } from "./seed";
import { startFake } from "./test-client";

const user = fakeIds.testUser;

describe("the starting state", () => {
  it("has 34 PCs, 7 PS5s, R1 on a PS4, 5 levels and 6 customers with glitch_test", async () => {
    const { call } = await startFake();
    const { Machines } = await call("machines/get-all", {});
    const { Devices } = await call("consoles/get-all", {});
    const { Groups } = await call("user-groups/list_v2", {});
    expect(Machines).toHaveLength(34);
    expect(new Set(Machines.map((machine) => machine.State))).toEqual(new Set(["ReadyForUser"]));
    expect(Devices.filter(({ Type }) => Type === "Ps5")).toHaveLength(7);
    expect(Devices).toHaveLength(8);
    expect(Devices.find(({ Uuid }) => Uuid === fakeIds.console(8))).toMatchObject({
      Name: "R1",
      Type: "Ps4",
    });
    expect(Groups.map((group) => group.Name)).toEqual([
      "Rookie",
      "Player",
      "Pro",
      "Glitcher",
      "Legend",
    ]);

    const first = await call("users/summaries", {});
    const second = await call("users/summaries", { PaginationToken: first.PaginationToken ?? "" });
    const names = [...first.Users, ...second.Users].map((customer) => customer.Username);
    expect(names).toHaveLength(6);
    expect(names).toContain("glitch_test");
    expect(second.PaginationToken).toBeNull();
  });
});

describe("customers", () => {
  it("are created once, and then found by username in any case", async () => {
    const { call } = await startFake();
    const made = await call("users/create", { User: { Username: "Sami99", Password: "xy" } });
    expect(made.Errors).toEqual([]);
    expect(await call("users/check-username", { Username: "sami99" })).toEqual({ Exists: true });
    const { User } = await call("users/user-details", { Username: "sami99" });
    expect(User).toMatchObject({ Uuid: made.UserUuid, Balance: 0, GroupUuid: fakeIds.group(1) });
  });

  it("get a list of errors, not a failed status, for a taken username", async () => {
    const { call } = await startFake();
    const refused = await call("users/create", {
      User: { Username: "GLITCH_test", Password: "xy" },
    });
    expect(refused.UserUuid).toBe("");
    expect(refused.Errors).toHaveLength(1);
  });

  it("are created only once for one X-Correlation-Id, which is required", async () => {
    const { call, send } = await startFake();
    const input = { User: { Username: "new_player", Password: "xy" } };
    expect((await send("users/create", input, { correlationId: null })).status).toBe(400);
    const first = await call("users/create", input, { correlationId: "k1" });
    expect(await call("users/create", input, { correlationId: "k1" })).toEqual(first);
    const changed = { User: { Username: "other_player", Password: "xy" } };
    expect((await send("users/create", changed, { correlationId: "k1" })).status).toBe(409);
  });

  it.each([undefined, "", "x"])("are refused with the password %j", async (Password) => {
    const { call } = await startFake();
    const refused = await call("users/create", { User: { Username: "new_player", Password } });
    expect(refused.Errors).toEqual(["Password is too short"]);
  });

  it("get the same refusal for the same X-Correlation-Id", async () => {
    const { call } = await startFake();
    const input = { User: { Username: "glitch_test", Password: "xy" } };
    const first = await call("users/create", input, { correlationId: "k1" });
    expect(first.Errors).toHaveLength(1);
    expect(await call("users/create", input, { correlationId: "k1" })).toEqual(first);
  });

  it("an unknown username is a 400, as at the real ggLeap", async () => {
    const { send } = await startFake();
    const refused = await send("users/user-details", { Username: "nobody_here" });
    expect(refused.status).toBe(400);
    expect(errorResponseSchema.parse(await refused.json())).toMatchObject({
      ErrorCode: "ValidationFailed",
      ValidationFailures: [{ PropertyName: "Username" }],
    });
  });

  it("have no details when the Uuid is unknown", async () => {
    const { call, send } = await startFake();
    expect((await call("users/user-details", { Uuid: "nope" })).User).toBeUndefined();
    expect((await send("users/user-details", {})).status).toBe(400);
  });

  it("get a temporary password, or the reason why not", async () => {
    const { call } = await startFake();
    const reset = (changes: object) =>
      call("users/reset-password", { Uuid: user, TemporaryPassword: "x", ...changes });
    expect((await reset({})).Error).toBeUndefined();
    expect((await reset({ Uuid: "nope" })).Error).toBe("UserNotFound");
    expect((await reset({ ExpiresInMinutes: 4 })).Error).toBe("InvalidExpiry");
  });

  it("move to a level", async () => {
    const { call, send } = await startFake();
    await call("user-groups/apply-free-group", {
      UserUuids: [user],
      UserGroupUuid: fakeIds.group(3),
    });
    expect((await call("users/user-details", { Uuid: user })).User?.GroupUuid).toBe(
      fakeIds.group(3),
    );
    const unknown = { UserUuids: [user], UserGroupUuid: "nope" };
    expect((await send("user-groups/apply-free-group", unknown)).status).toBe(400);
  });
});

describe("money", () => {
  const topUp = { Uuid: user, Amount: 20, PaymentMethod: "Cash" } as const;

  it("pays twice for a blind retry, whatever the X-Correlation-Id", async () => {
    const { call } = await startFake();
    await call("users/add-balance", topUp, { correlationId: "k1" });
    await call("users/add-balance", topUp, { correlationId: "k1" });
    expect((await call("users/user-details", { Uuid: user })).User?.Balance).toBe(40);
  });

  it("with replay on, refuses another amount or a wrong body under a used id", async () => {
    const { call, control, send } = await startFake();
    await control("replay", { endpoint: "users/add-balance", on: true });
    await call("users/add-balance", topUp, { correlationId: "k1" });
    const again = (change: object) =>
      send("users/add-balance", { ...topUp, ...change }, { correlationId: "k1" });
    expect((await again({ Amount: 30 })).status).toBe(409);
    expect((await again({ Amount: "a lot" })).status).toBe(400);
    expect((await call("users/user-details", { Uuid: user })).User?.Balance).toBe(20);
  });

  it("with replay on, adds balance once per id and writes it to the history", async () => {
    const { call, control, send } = await startFake();
    await control("replay", { endpoint: "users/add-balance", on: true });
    await call("users/add-balance", topUp, { correlationId: "k1" });
    await call("users/add-balance", topUp, { correlationId: "k1" });
    expect((await send("users/add-balance", topUp, { correlationId: null })).status).toBe(400);
    expect((await call("users/user-details", { Uuid: user })).User?.Balance).toBe(20);
    const { Transactions } = await call("transactions/history", {});
    expect(Transactions).toHaveLength(1);
    expect(Transactions[0]?.Details).toMatchObject({ TotalGross: 20, User: { Uuid: user } });
  });

  it("refuses zero, a minus, a third decimal and an unknown customer", async () => {
    const { send } = await startFake();
    for (const change of [{ Amount: 0 }, { Amount: -5 }, { Amount: 1.005 }, { Uuid: "nope" }]) {
      expect((await send("users/add-balance", { ...topUp, ...change })).status).toBe(400);
    }
  });

  it("pages the history, newest first", async () => {
    const { call, control } = await startFake();
    for (const Amount of [1, 2, 3]) {
      await call("users/add-balance", { ...topUp, Amount });
      await control("clock", { advanceSeconds: 1 });
    }
    const amounts = (page: { Transactions: { Details: { TotalGross: number } }[] }) =>
      page.Transactions.map((transaction) => transaction.Details.TotalGross);
    const first = await call("transactions/history", { Limit: 2 });
    expect(amounts(first)).toEqual([3, 2]);
    const rest = await call("transactions/history", {
      Limit: 2,
      PaginationToken: first.PaginationToken ?? "",
    });
    expect(amounts(rest)).toEqual([1]);
    expect(rest.PaginationToken).toBeNull();
  });

  it("refuses a page token it did not give out", async () => {
    const { send } = await startFake();
    for (const PaginationToken of ["page-from--5", "page-from-", "page-from-1e3", "nope"]) {
      expect((await send("transactions/history", { PaginationToken })).status).toBe(400);
    }
  });

  it("lists prices, with game passes as offers", async () => {
    const { call } = await startFake();
    const { Products, Offers } = await call("pos/products/get-all", {});
    expect(Products.length).toBeGreaterThan(0);
    expect(Offers.length).toBeGreaterThan(0);
  });
});

describe("console sessions", () => {
  const login = { DeviceUuid: fakeIds.console(5), UserUuid: user, Action: "Login" } as const;

  it("start and stop with user-action and show in the customer's sessions", async () => {
    const { call, control } = await startFake();
    await call("consoles/user-action", login);
    await control("clock", { advanceSeconds: 90 });
    const consoleFive = async () => (await call("consoles/get-all", {})).Devices[4];
    expect((await consoleFive())?.Users).toEqual([user]);
    const sessions = async () =>
      (await call("sessions/get-user-sessions", { UserUuid: user })).Sessions;
    expect(await sessions()).toMatchObject([
      { DeviceUuid: fakeIds.console(5), MachineUuid: null, Seconds: 90, Ended: false },
    ]);

    await call("consoles/user-action", { ...login, Action: "Logout" });
    await control("clock", { advanceSeconds: 90 });
    expect((await consoleFive())?.Users).toEqual([]);
    expect(await sessions()).toMatchObject([{ Seconds: 90, Ended: true }]);
  });

  it("refuse a second login, a logout of someone not there, and an unknown device", async () => {
    const { call, send } = await startFake();
    expect((await send("consoles/user-action", { ...login, Action: "Logout" })).status).toBe(400);
    await call("consoles/user-action", login);
    expect((await send("consoles/user-action", login)).status).toBe(400);
    const unknown = { ...login, DeviceUuid: "nope" };
    expect((await send("consoles/user-action", unknown)).status).toBe(400);
  });

  it("can be filtered by time", async () => {
    const { call } = await startFake();
    await call("consoles/user-action", login);
    const tomorrow = { UserUuid: user, Start: "2026-12-24T00:00:00Z" };
    expect((await call("sessions/get-user-sessions", tomorrow)).Sessions).toEqual([]);
  });
});
