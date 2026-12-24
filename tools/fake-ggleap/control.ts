import { z } from "zod";
import {
  correlationIdEndpoints,
  endpoints,
  machineStates,
  newBookingSchema,
  type EndpointName,
} from "../../src/server/ggleap/schemas";
import { addBooking } from "./booking-rules";
import type { Clock } from "./clock";
import { invalid, notFound, schemaError } from "./errors";
import type { Faults } from "./faults";
import type { Limiter } from "./limiter";
import { endSessions, startSession, type State } from "./state";

export type Controls = {
  clock: Clock;
  limiter: Limiter;
  faults: Faults;
  state: State;
  reset: () => void;
};

const YEAR_SECONDS = 366 * 86_400;
const count = z.int().min(1).default(1);
const endpoint = z.enum(Object.keys(endpoints) as EndpointName[]).optional();
const byUuidOrName = { uuid: z.string().optional(), name: z.string().optional() };
const positive = z.int().min(0).optional();

function route<S extends z.ZodType>(
  schema: S,
  run: (body: z.output<S>, controls: Controls) => unknown,
) {
  return (rawBody: unknown, controls: Controls): unknown => {
    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) throw schemaError(parsed.error);
    return run(parsed.data, controls) ?? {};
  };
}

function pick<T extends { uuid: string; name: string }>(
  items: T[],
  what: string,
  { uuid, name }: { uuid?: string; name?: string },
): T {
  const found = items.find((item) => (uuid ? item.uuid === uuid : item.name === name));
  if (!found) throw notFound(what);
  return found;
}

function requireUsers(state: State, uuids: readonly string[]): void {
  for (const uuid of uuids) {
    if (!state.users.some((user) => user.uuid === uuid)) throw notFound("The user");
  }
}

const routes: Record<string, (rawBody: unknown, controls: Controls) => unknown> = {
  reset: route(z.strictObject({}), (_body, { reset }) => reset()),

  clock: route(
    z.strictObject({
      now: z.iso.datetime({ offset: true }).optional(),
      advanceSeconds: z.number().min(-YEAR_SECONDS).max(YEAR_SECONDS).optional(),
      freeze: z.boolean().optional(),
    }),
    ({ now, advanceSeconds, freeze }, { clock }) => {
      if (now !== undefined) clock.set(Date.parse(now));
      if (advanceSeconds) clock.set(clock.now() + advanceSeconds * 1000);
      if (freeze !== undefined) clock.freeze(freeze);
      return { now: new Date(clock.now()).toISOString(), frozen: clock.frozen };
    },
  ),

  latency: route(
    z.strictObject({
      ms: z.int().min(0).max(60_000),
      count: z.int().min(1).default(Infinity),
      endpoint,
      lost: z.boolean().default(false),
    }),
    ({ ms, count, endpoint, lost }, { faults }) => {
      faults.latency = { ms, left: count, endpoint, lost };
    },
  ),

  fail: route(
    z.strictObject({
      status: z.int().min(400).max(599),
      count,
      endpoint,
      afterWrite: z.boolean().default(false),
    }),
    ({ status, count, endpoint, afterWrite }, { faults }) => {
      faults.failure = { status, left: count, endpoint, afterWrite };
    },
  ),

  "drop-response": route(z.strictObject({ count, endpoint }), ({ count, endpoint }, { faults }) => {
    faults.drop = { left: count, endpoint };
  }),

  machine: route(
    z.strictObject({
      ...byUuidOrName,
      state: z.enum(machineStates),
      userUuid: z.string().nullish(),
      hasGuest: z.boolean().default(false),
    }),
    ({ state: next, userUuid = null, hasGuest, ...which }, { state, clock }) => {
      const machine = pick(state.machines, "The PC", which);
      if (userUuid) requireUsers(state, [userUuid]);
      if (machine.userUuid !== userUuid) {
        const place = { machineUuid: machine.uuid, deviceUuid: null };
        endSessions(state, place, clock.now());
        if (userUuid) startSession(state, userUuid, place, clock.now());
      }
      Object.assign(machine, { state: next, userUuid, hasGuest, changedAt: clock.now() });
    },
  ),

  console: route(
    z.strictObject({
      ...byUuidOrName,
      users: z.array(z.string()).optional(),
      guests: z.array(z.string()).optional(),
      deleted: z.boolean().optional(),
    }),
    ({ users, guests, deleted, ...which }, { state, clock }) => {
      const device = pick(state.consoles, "The console", which);
      if (users) {
        requireUsers(state, users);
        const place = { machineUuid: null, deviceUuid: device.uuid };
        const left = device.users.filter((uuid) => !users.includes(uuid));
        const arrived = users.filter((uuid) => !device.users.includes(uuid));
        for (const uuid of left) endSessions(state, place, clock.now(), uuid);
        for (const uuid of arrived) startSession(state, uuid, place, clock.now());
        device.users = users;
      }
      device.guests = guests ?? device.guests;
      device.deleted = deleted ?? device.deleted;
    },
  ),

  coins: route(
    z.strictObject({
      userUuid: z.string().optional(),
      username: z.string().optional(),
      amount: z.int(),
    }),
    ({ userUuid, username, amount }, { state, clock }) => {
      const user = state.users.find((item) =>
        userUuid ? item.uuid === userUuid : item.username === username,
      );
      if (!user) throw notFound("The user");
      if (user.coins + amount < 0) throw invalid("amount", "The balance would be below zero");
      user.coins += amount;
      const change = { uuid: crypto.randomUUID(), at: clock.now(), userUuid: user.uuid, amount };
      state.coinChanges.push(change);
      return { coins: user.coins };
    },
  ),

  booking: route(
    z.strictObject({ booking: newBookingSchema, allowOverlap: z.boolean().default(false) }),
    ({ booking, allowOverlap }, { state, clock }) => ({
      BookingUuid: addBooking(state, clock.now(), booking, "WebAdmin", allowOverlap),
    }),
  ),

  // Nothing is checked: staff can do more in the admin than the API allows, and ggLeap may drop rows.
  "change-booking": route(
    z.strictObject({
      uuid: z.string(),
      start: z.iso.datetime({ offset: true }).optional(),
      minutes: z.int().optional(),
      machines: z.array(z.string()).optional(),
      consoles: z.array(z.string()).optional(),
      deleted: z.boolean().optional(),
      finished: z.boolean().optional(),
      dropped: z.boolean().optional(),
    }),
    ({ uuid, start, finished, dropped, ...changes }, { state, clock }) => {
      const booking = state.bookings.find((item) => item.uuid === uuid);
      if (!booking) throw notFound("The booking");
      Object.assign(booking, changes, { updatedAt: clock.now() });
      if (start !== undefined) booking.start = Date.parse(start);
      if (finished !== undefined) booking.finishedAt = finished ? clock.now() : null;
      if (dropped) state.bookings = state.bookings.filter((item) => item !== booking);
    },
  ),

  "list-bookings": route(z.strictObject({}), (_body, { state }) => ({ bookings: state.bookings })),

  limits: route(
    z.strictObject({ perMinute: positive, perDay: positive, authPerMinute: positive }),
    (limits, { limiter }) => limiter.change(limits),
  ),

  replay: route(
    z.strictObject({ endpoint: z.enum(correlationIdEndpoints), on: z.boolean() }),
    ({ endpoint, on }, { state }) => {
      state.replay[endpoint] = on;
    },
  ),

  metadata: route(z.strictObject({ returned: z.boolean() }), ({ returned }, { state }) => {
    state.returnMetadata = returned;
  }),
};

export function runControl(name: string, rawBody: unknown, controls: Controls): unknown {
  const run = Object.hasOwn(routes, name) ? routes[name] : undefined;
  if (!run) throw notFound(`The control route "${name}"`);
  return run(rawBody, controls);
}
