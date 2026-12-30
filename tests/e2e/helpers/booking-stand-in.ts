/*
 * One booking for the short-link tests, where no local Supabase runs: the reads that
 * `customerRequest` and `customerBookings` make. Who may see it is as in `own_booking`: its account, or its browser.
 */
import type { OwnBooking, OwnBookings } from "../../../src/server/booking/own-booking";

export interface StandInBooking {
  id: string;
  code: string;
  /** The browser's mark, for a booking made without an account. */
  browser: string | null;
  /** The email of the account that made it. */
  email: string | null;
}

const bookings: StandInBooking[] = [];

/** An empty center, open every day, so that the details screen can be opened for a real choice. */
const map = () => ({
  readAt: new Date().toISOString(),
  liveAt: null,
  live: {},
  busy: [],
  closedStations: [],
  rules: {
    minMinutes: 60,
    maxMinutes: 360,
    stepMinutes: 60,
    raceMinMinutes: 30,
    raceMaxMinutes: 180,
    raceStepMinutes: 30,
    horizonDays: 7,
    leadMinutes: 10,
    walkinBufferMinutes: 60,
    maxStations: 10,
    bookingEnabled: true,
  },
  schedule: {
    hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      opens: "12:00",
      closes: "02:00",
      closed: false,
    })),
    closures: [],
    utcOffsetMinutes: null,
  },
});

interface Call {
  method: string;
  url: URL;
  body: Record<string, unknown>;
  /** The id of the account with this email, if there is one. */
  accountOf: (email: string) => string | undefined;
}

/** The answer, or undefined when the call is not about the booking. */
export function bookingStandIn({ method, url, body, accountOf }: Call): unknown {
  const path = url.pathname;
  if (path === "/_stand-in/booking" && method === "POST") {
    bookings.push(body as unknown as StandInBooking);
    return {};
  }
  if (path === "/rest/v1/rpc/map_snapshot") return map();
  if (path === "/rest/v1/bookings") {
    const code = url.searchParams.get("code")?.slice(3);
    return bookings.filter((each) => each.code === code).map(({ id }) => ({ id }));
  }
  if (path === "/rest/v1/stations") return [{ id: "pc-20", label: "20", zone_id: "vip1" }];
  if (path === "/rest/v1/zones") {
    return [{ id: "vip1", name_ar: "غرفة VIP 1", name_en: "VIP room 1", floor: 0 }];
  }
  const isMine = (booking: StandInBooking) =>
    (booking.browser !== null && booking.browser === body.p_browser) ||
    (booking.email !== null && accountOf(booking.email) === body.p_profile_id);
  if (path === "/rest/v1/rpc/own_bookings") {
    const upcoming = bookings.filter(isMine).map(shown);
    return { cutoff_minutes: 45, upcoming, past: [] } satisfies OwnBookings;
  }
  if (path !== "/rest/v1/rpc/own_booking") return undefined;
  const booking = bookings.find(({ id }) => id === body.p_id);
  return booking && isMine(booking) ? shown(booking) : null;
}

/* The app's own type, so that a new field of the row fails `pnpm typecheck` here. */
function shown(booking: StandInBooking): OwnBooking {
  return {
    id: booking.id,
    code: booking.code,
    status: "requested",
    refusal_reason: null,
    device: "pc",
    station_ids: ["pc-20"],
    starts_at: "2030-01-01T18:00:00Z",
    ends_at: "2030-01-01T20:00:00Z",
    controllers: null,
    request_expires_at: "2030-01-01T12:00:00Z",
    login: null,
    cancel: { state: "open", until: null },
    late_minutes: null,
  };
}
