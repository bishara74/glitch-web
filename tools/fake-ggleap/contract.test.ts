// @vitest-environment node
import { describe, expect, it } from "vitest";
import { endpoints, type EndpointName, type GgLeapRequest } from "../../src/server/ggleap/schemas";
import { fakeIds } from "./seed";
import { startFake } from "./test-client";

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
  "bookings/create": () => ({ Booking: booking }),
  "bookings/update": async ({ call }) => ({
    ...(await call("bookings/create", { Booking: booking })),
    Duration: 120,
  }),
  "bookings/finish": ({ call }) =>
    call("bookings/create", { Booking: { ...booking, Start: "2026-12-23T09:30:00Z" } }),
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
  "users/summaries": () => ({}),
  "users/add-balance": () => ({ Uuid: fakeIds.testUser, Amount: 1, PaymentMethod: "Cash" }),
  "transactions/history": () => ({ Limit: 10 }),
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

  it("answers 404 for an unknown path and 405 for the wrong method", async () => {
    const { fake } = await startFake();
    const get = (path: string) => fake.fetch(new Request(`http://fake.test/${path}`));
    expect((await get("no/such-endpoint")).status).toBe(404);
    expect((await get("bookings/create")).status).toBe(405);
  });
});

describe("response schemas", () => {
  it("ignore fields that are not in the spec", () => {
    const parsed = endpoints["coins/all-balances"].response.parse({ Balances: {}, New: 1 });
    expect(parsed).toEqual({ Balances: {} });
  });

  it("read a machine state added later as Unknown, but fail when the state is missing", () => {
    const machine = { Uuid: "m", Name: "PC 01", State: "Dreaming" };
    const { response } = endpoints["machines/get-all"];
    expect(response.parse({ Machines: [machine] }).Machines[0]?.State).toBe("Unknown");
    expect(response.safeParse({ Machines: [{ ...machine, State: undefined }] }).success).toBe(
      false,
    );
  });
});
