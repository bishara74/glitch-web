// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { endpoints, type EndpointName, type GgLeapRequest } from "../../src/server/ggleap/schemas";
import { fakeIds } from "./seed";
import { errorOf, NOON, startFake } from "./test-client";

const booking = {
  Name: "GLITCH",
  Start: "2026-12-23T16:00:00Z",
  Duration: 60,
  Machines: [fakeIds.machine(1)],
};

type Fake = Awaited<ReturnType<typeof startFake>>;
/** One valid call per endpoint. A new endpoint without an entry here does not compile. */
const samples: {
  [N in EndpointName]: (fake: Fake) => GgLeapRequest<N> | Promise<GgLeapRequest<N>>;
} = {
  "authorization/public-api/auth": () => ({ AuthToken: "a-token" }),
  "machines/get-all": () => ({}),
  "consoles/get-all": () => ({}),
  "consoles/user-action": () => ({
    DeviceUuid: fakeIds.console(1),
    UserUuid: fakeIds.testUser,
    Action: "Login",
  }),
  "bookings/get-bookings": () => ({ Date: "2026-12-23", Days: 2, ExpandMachines: true }),
  "bookings/get-booking": ({ call }) => call("bookings/create", { Booking: booking }),
  "bookings/create": () => ({ Booking: booking }),
  "bookings/update": async ({ call }) => ({
    ...(await call("bookings/create", { Booking: booking })),
    Duration: 120,
  }),
  "bookings/finish": ({ call }) =>
    call("bookings/create", { Booking: { ...booking, Start: NOON } }),
  "bookings/delete": async ({ call }) => ({
    ...(await call("bookings/create", { Booking: booking })),
    Reason: "Canceled",
  }),
  "bookings/get-available-machines": () => ({ Start: booking.Start, Duration: 60 }),
  "bookings/reassign-booked-machine": async ({ call }) => ({
    MachineUuid: fakeIds.machine(1),
    BookingUuids: [(await call("bookings/create", { Booking: booking })).BookingUuid],
  }),
  "users/check-username": () => ({ Username: "glitch_test" }),
  "users/create": () => ({ User: { Username: "new_player", Password: "made-up" } }),
  "users/reset-password": () => ({ Uuid: fakeIds.testUser, TemporaryPassword: "made-up" }),
  "users/user-details": () => ({ Uuid: fakeIds.testUser }),
  "users/delete": () => ({ Uuid: fakeIds.testUser }),
  "users/summaries": () => ({}),
  "users/add-balance": () => ({ Uuid: fakeIds.testUser, Amount: 1, PaymentMethod: "Cash" }),
  "transactions/history": () => ({ Limit: 10 }),
  "transactions/search": () => ({ TimeFrameType: "Today" }),
  "transactions/refund": async ({ call }) => {
    const topUp = { Uuid: fakeIds.testUser, Amount: 1, PaymentMethod: "Cash" } as const;
    await call("users/add-balance", topUp);
    const { Transactions } = await call("transactions/history", { Limit: 1 });
    const TransactionUuid = Transactions[0]?.TransactionUuid ?? "";
    return { TransactionUuid, Cart: { balance: 1 }, PartialRefundAmounts: {} };
  },
  "activity-logs/search": () => ({
    "Actions[]": ["AdjustCoins"],
    "UserUuids[]": ["u"],
    TimeFrameType: "Last7Days",
  }),
  "leaderboards/coins": () => ({ PageSize: 10, PeriodOffset: -1 }),
  "sessions/get-user-sessions": () => ({ UserUuid: fakeIds.testUser }),
  "coins/all-balances": () => ({}),
  "coins/balance": () => ({ "UserUuids[]": [fakeIds.testUser] }),
  "user-groups/list_v2": () => ({}),
  "user-groups/apply-free-group": () => ({
    UserUuids: [fakeIds.testUser],
    UserGroupUuid: fakeIds.group(2),
  }),
  "pos/products/get-all": () => ({}),
};

describe("every endpoint", () => {
  it.each(Object.keys(endpoints) as EndpointName[])(
    "%s answers in the shape of the shared schema",
    async (name) => {
      const fake = await startFake();
      const response = await fake.send(name, await samples[name](fake));
      const body: unknown = response.status === 204 ? undefined : await response.json();
      expect(response.ok).toBe(true);
      expect(endpoints[name].response.safeParse(body).error).toBeUndefined();
    },
  );

  it("refuses a field ggLeap does not know", async () => {
    const { send } = await startFake();
    const typo = { Booking: { ...booking, Consoles: [fakeIds.console(1)] } };
    expect((await send("bookings/create", typo)).status).toBe(400);
  });

  it("refuses a search of the activity log without a time frame, as the real ggLeap does", async () => {
    const { send } = await startFake();
    const search = { "Actions[]": ["AdjustCoins" as const], Limit: 50 };
    // @ts-expect-error -- our own code cannot send this form
    const refused = await send("activity-logs/search", search);
    expect(refused.status).toBe(400);
    expect((await errorOf(refused)).ValidationFailures).toMatchObject([
      { PropertyName: "TimeFrameType" },
    ]);
    const good = await send("activity-logs/search", { ...search, TimeFrameType: "Last7Days" });
    expect(good.status).toBe(200);
  });

  it("refuses a body that is not sent as JSON", async () => {
    const { fake, signIn } = await startFake();
    const authorization = `Bearer ${await signIn()}`;
    const sendAs = (type: string) =>
      fake.fetch(
        new Request("http://fake.test/bookings/create", {
          method: "POST",
          headers: { authorization, "content-type": type },
          body: JSON.stringify({ Booking: booking }),
        }),
      );
    expect((await sendAs("text/plain")).status).toBe(415);
    expect((await sendAs("application/json; charset=utf-8")).status).toBe(200);
  });

  it("answers 500 with a JSON body when the fake itself fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { send } = await startFake({
      sleep: () => Promise.reject(new Error("broken")),
    }).then(async (fake) => {
      await fake.control("latency", { ms: 1 });
      return fake;
    });
    const response = await send("machines/get-all", {});
    expect(response.status).toBe(500);
    expect((await errorOf(response)).ErrorCode).toBe("InternalError");
    log.mockRestore();
  });

  it("answers 404 for an unknown path and 405 for the wrong method", async () => {
    const { fake } = await startFake();
    const get = (path: string) => fake.fetch(new Request(`http://fake.test/${path}`));
    expect((await get("no/such-endpoint")).status).toBe(404);
    expect((await get("bookings/create")).status).toBe(405);
  });
});

describe("request schemas", () => {
  it("never reset a password without a temporary one", () => {
    const { request } = endpoints["users/reset-password"];
    expect(request.safeParse({ Uuid: "u" }).success).toBe(false);
    expect(request.safeParse({ Uuid: "u", TemporaryPassword: "" }).success).toBe(false);
  });
});

describe("response schemas", () => {
  it("ignore fields that are not in the spec", () => {
    const parsed = endpoints["coins/all-balances"].response.parse({ Balances: {}, New: 1 });
    expect(parsed).toEqual({ Balances: {} });
  });

  it("read a machine state added later as Unknown, but fail when the state is missing", () => {
    const machine = { Uuid: fakeIds.machine(1), Name: "PC 01", State: "Dreaming" };
    const { response } = endpoints["machines/get-all"];
    expect(response.parse({ Machines: [machine] }).Machines[0]?.State).toBe("Unknown");
    expect(response.safeParse({ Machines: [{ ...machine, State: undefined }] }).success).toBe(
      false,
    );
  });
});
