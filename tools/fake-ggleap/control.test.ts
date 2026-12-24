// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { DroppedResponseError } from "./handler";
import { fakeIds } from "./seed";
import { startFake } from "./test-client";

const pc = fakeIds.machine;
const user = fakeIds.testUser;
const booking = {
  Name: "GLITCH AB12",
  Start: "2026-12-23T18:00:00Z",
  Duration: 60,
  Machines: [pc(1)],
  UserUuid: user,
};
const day = { Date: "2026-12-23" };

describe("/__control", () => {
  it("needs no JWT and is not counted", async () => {
    const { control, send } = await startFake();
    for (let i = 0; i < 50; i++) await control("clock", { advanceSeconds: 0 });
    expect((await send("machines/get-all", {})).status).toBe(200);
  });

  it("answers 404 for an unknown route and 400 for a wrong body", async () => {
    const { control } = await startFake();
    expect((await control("nope")).status).toBe(404);
    expect((await control("clock", { advanceSeconds: "a lot" })).status).toBe(400);
    expect((await control("clock", { advanceSeconds: 1e300 })).status).toBe(400);
    expect((await control("limits", { perminute: 5 })).status).toBe(400);
  });
});

describe("clock", () => {
  it("jumps to a time, stands still, and runs again", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-23T10:00:00Z"), toFake: ["Date"] });
    try {
      const { control } = await startFake({ now: undefined });
      const now = async (body: object) => (await control("clock", body)).json();
      await now({ now: "2027-01-01T00:00:00Z" });
      vi.advanceTimersByTime(5_000);
      expect(await now({ freeze: true })).toEqual({
        now: "2027-01-01T00:00:05.000Z",
        frozen: true,
      });
      vi.advanceTimersByTime(5_000);
      expect(await now({ freeze: false })).toMatchObject({ now: "2027-01-01T00:00:05.000Z" });
      vi.advanceTimersByTime(5_000);
      expect(await now({ advanceSeconds: 10 })).toMatchObject({ now: "2027-01-01T00:00:20.000Z" });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("reset", () => {
  it("brings back the starting state", async () => {
    const { control, call, signIn } = await startFake();
    await call("bookings/create", { Booking: booking });
    await control("coins", { username: "glitch_test", amount: 10 });
    await control("reset");
    await signIn();
    expect((await call("bookings/get-bookings", day)).Bookings).toEqual([]);
    expect((await call("coins/all-balances", {})).Balances[user]).toBeUndefined();
  });
});

describe("latency", () => {
  it("delays the next answers, after the write has landed", async () => {
    const waits: number[] = [];
    const sleep = async (ms: number) => void waits.push(ms);
    const { control, call } = await startFake({ sleep });
    await control("latency", { ms: 9_000, count: 1 });
    await call("bookings/create", { Booking: booking });
    await call("machines/get-all", {});
    expect(waits).toEqual([9_000]);
    await control("latency", { ms: 200 });
    await call("machines/get-all", {});
    await call("machines/get-all", {});
    await control("latency", { ms: 0 });
    await call("machines/get-all", {});
    expect(waits).toEqual([9_000, 200, 200]);
  });

  it("can lose the call on its way, so that nothing happens", async () => {
    const waits: number[] = [];
    const { control, call, send } = await startFake({ sleep: async (ms) => void waits.push(ms) });
    await control("latency", { ms: 9_000, count: 1, lost: true });
    await expect(send("bookings/create", { Booking: booking })).rejects.toThrow("dropped");
    expect(waits).toEqual([9_000]);
    expect((await call("bookings/get-bookings", day)).Bookings).toEqual([]);
  });
});

describe("change-booking and list-bookings", () => {
  it("changes a booking without a check, drops it, and lists what is there", async () => {
    const { control, call } = await startFake();
    const { BookingUuid: uuid } = await call("bookings/create", { Booking: booking });
    await control("change-booking", { uuid, minutes: 30, deleted: true, finished: true });
    const [changed] = (await call("bookings/get-bookings", day)).Bookings;
    expect(changed).toMatchObject({ Duration: 30, Deleted: true, FinishedAt: expect.any(String) });
    await control("change-booking", { uuid, dropped: true });
    expect((await call("bookings/get-bookings", day)).Bookings).toEqual([]);
    expect((await control("change-booking", { uuid })).status).toBe(404);
  });
});

describe("fail", () => {
  it("fails the next N calls without applying them", async () => {
    const { control, call, send } = await startFake();
    await control("fail", { status: 503, count: 2 });
    expect((await send("bookings/create", { Booking: booking })).status).toBe(503);
    expect((await send("machines/get-all", {})).status).toBe(503);
    expect((await call("bookings/get-bookings", day)).Bookings).toEqual([]);
  });

  it("can fail after the write landed, and then waits for a write that lands", async () => {
    const { control, call, send } = await startFake();
    await control("fail", { status: 502, afterWrite: true });
    expect((await call("bookings/get-bookings", day)).Bookings).toEqual([]);
    expect((await send("bookings/create", { Booking: booking })).status).toBe(502);
    expect((await call("bookings/get-bookings", day)).Bookings).toHaveLength(1);
    expect((await send("bookings/create", { Booking: booking })).status).toBe(409);
  });

  it("can wait for one endpoint", async () => {
    const { control, send } = await startFake();
    await control("fail", { status: 500, count: 1, endpoint: "coins/all-balances" });
    expect((await send("machines/get-all", {})).status).toBe(200);
    expect((await send("coins/all-balances", {})).status).toBe(500);
    expect((await send("coins/all-balances", {})).status).toBe(200);
  });
});

describe("drop-response", () => {
  it("applies the write and loses the answer, so a blind retry meets its own booking", async () => {
    const { control, call, send } = await startFake();
    await control("drop-response", { count: 1 });
    // A read in between is not a write, so it does not use up the drop.
    await call("machines/get-all", {});
    await expect(send("bookings/create", { Booking: booking })).rejects.toThrow(
      DroppedResponseError,
    );
    expect((await call("bookings/get-bookings", day)).Bookings).toHaveLength(1);
    expect((await send("bookings/create", { Booking: booking })).status).toBe(409);
  });

  it("waits for a write that lands", async () => {
    const { control, send } = await startFake();
    const signUp = (Username: string) =>
      send("users/create", { User: { Username, Password: "xy" } }, { correlationId: Username });
    await signUp("first_one");
    await control("drop-response", { count: 1 });
    const nowhere = { Booking: { ...booking, Machines: ["nope"] } };
    expect((await send("bookings/create", nowhere)).status).toBe(400);
    expect((await signUp("glitch_test")).status).toBe(200); // 200 with Errors
    expect((await signUp("first_one")).status).toBe(200); // a replay
    await expect(signUp("second_one")).rejects.toThrow(DroppedResponseError);
  });

  it("lets a retry with the same X-Correlation-Id through without paying twice", async () => {
    const { control, call, send } = await startFake();
    const topUp = { Uuid: user, Amount: 50, PaymentMethod: "Cash" } as const;
    await control("replay", { endpoint: "users/add-balance", on: true });
    await control("drop-response", { count: 1, endpoint: "users/add-balance" });
    await expect(send("users/add-balance", topUp, { correlationId: "k" })).rejects.toThrow();
    await call("users/add-balance", topUp, { correlationId: "k" });
    expect((await call("users/user-details", { Uuid: user })).User?.Balance).toBe(50);
  });
});

describe("machine and console", () => {
  it("put a customer on a PC and take them off, with a session", async () => {
    const { control, call } = await startFake();
    await control("machine", { name: "PC 07", state: "UserLoggedIn", userUuid: user });
    const seven = async () => (await call("machines/get-all", {})).Machines[6];
    expect(await seven()).toMatchObject({ State: "UserLoggedIn", UserUuid: user });
    await control("clock", { advanceSeconds: 60 });
    await control("machine", { uuid: pc(7), state: "Off" });
    expect(await seven()).toMatchObject({ State: "Off", UserUuid: null, HasGuest: false });
    const { Sessions } = await call("sessions/get-user-sessions", { UserUuid: user });
    expect(Sessions).toMatchObject([{ MachineUuid: pc(7), Seconds: 60, Ended: true }]);
  });

  it("put a guest on a console, and remove a console", async () => {
    const { control, call } = await startFake();
    await control("console", { name: "PS5 1", guests: ["Guest 1"] });
    await control("console", { name: "PS5 2", deleted: true });
    const { Devices } = await call("consoles/get-all", {});
    expect(Devices[0]).toMatchObject({ Guests: ["Guest 1"], Users: [] });
    expect(Devices[1]?.Deleted).toBe(true);
  });

  it("refuse a device, a state or a customer that does not exist", async () => {
    const { control } = await startFake();
    expect((await control("machine", { name: "PC 99", state: "Off" })).status).toBe(404);
    expect((await control("machine", { name: "PC 01", state: "Asleep" })).status).toBe(400);
    const stranger = { name: "PC 01", state: "UserLoggedIn", userUuid: "nope" };
    expect((await control("machine", stranger)).status).toBe(404);
  });
});

describe("coins", () => {
  it("rise and fall, never below zero, and zero is left out of all-balances", async () => {
    const { control, call } = await startFake();
    const all = async () => (await call("coins/all-balances", {})).Balances[user];
    expect(await all()).toBeUndefined();
    await control("coins", { username: "glitch_test", amount: 30 });
    expect(await all()).toBe(30);
    expect((await call("coins/balance", { "UserUuids[]": [user] })).Balances).toEqual({
      [user]: 30,
    });
    expect((await control("coins", { userUuid: user, amount: -31 })).status).toBe(400);
    await control("coins", { userUuid: user, amount: -30 });
    expect(await all()).toBeUndefined();
  });
});

describe("booking", () => {
  it("books as staff do in the ggLeap admin, even over another booking when told to", async () => {
    const { control, call } = await startFake();
    await call("bookings/create", { Booking: booking });
    const staff = { ...booking, Name: "Walk-in", UserUuid: null, GuestName: "Guest" };
    expect((await control("booking", { booking: staff })).status).toBe(409);
    expect((await control("booking", { booking: staff, allowOverlap: true })).status).toBe(200);
    const { Bookings } = await call("bookings/get-bookings", day);
    expect(Bookings.map((item) => item.CreatedFromClient)).toEqual(["PublicApi", "WebAdmin"]);
  });
});

describe("limits", () => {
  it("change, for example to the Pro plan or to almost nothing", async () => {
    const { control, send } = await startFake();
    await control("limits", { perMinute: 3 });
    expect((await send("machines/get-all", {})).status).toBe(200);
    expect((await send("machines/get-all", {})).status).toBe(200);
    expect((await send("machines/get-all", {})).status).toBe(429);
    await control("limits", { perMinute: 50, perDay: 5 });
    expect((await send("machines/get-all", {})).status).toBe(200);
    expect((await send("machines/get-all", {})).status).toBe(429);
  });
});
