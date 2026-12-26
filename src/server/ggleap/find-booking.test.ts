// @vitest-environment node
import { describe, expect, it } from "vitest";
import { bookingSchema, type GgLeapBooking } from "./schemas";
import type { Call } from "./client";
import { refuse } from "./errors";
import { findBookingByCode, isLive } from "./find-booking";

const booking = (BookingUuid: string, Name: string, more: object = {}): GgLeapBooking =>
  bookingSchema.parse({
    BookingUuid,
    Name,
    Start: "2026-12-23T18:00:00Z",
    Duration: 60,
    Machines: [],
    Consoles: [],
    ...more,
  });

function find(bookings: GgLeapBooking[], from: string, to = from, code = "GL-12") {
  const asked: unknown[] = [];
  const call = (async (_name: string, input: unknown) => {
    asked.push(input);
    return { ok: true, data: { Bookings: asked.length === 1 ? bookings : [] } };
  }) as unknown as Call;
  const window = { from: new Date(from), to: new Date(to) };
  const answer = findBookingByCode(call, code, window, { priority: "interactive" });
  return answer.then((result) => ({ result, asked }));
}
const NOON = "2026-12-23T10:00:00Z";
const foundIn = async (bookings: GgLeapBooking[]) => {
  const { result } = await find(bookings, NOON);
  return result.ok && result.data?.BookingUuid;
};

describe("findBookingByCode", () => {
  it("looks at the name first, then at the metadata", async () => {
    const byMetadata = booking("m", "Other", { Metadata: { glitch_id: "GL-12" } });
    expect(await foundIn([byMetadata, booking("n", "GL-12 Lina")])).toBe("n");
    expect(await foundIn([byMetadata])).toBe("m");
  });

  it("takes the whole code only", async () => {
    expect(await foundIn([booking("a", "GL-123"), booking("b", "XGL-12"), booking("c", "")])).toBe(
      undefined,
    );
  });

  it("does not take a code in the customer's name for ours", async () => {
    expect(await foundIn([booking("a", "GL-77 GL-12")])).toBe(undefined);
  });

  it("believes FinishedAt only when it can be the moment it ended", () => {
    const at = (FinishedAt: string | null) =>
      isLive(booking("a", "x", { FinishedAt }), new Date("2026-12-23T18:30:00Z"));
    expect(at("2026-12-23T18:20:00Z")).toBe(false);
    const others = [
      "2026-12-23T19:00:00Z",
      "0001-01-01T00:00:00Z",
      "2026-12-23T17:59:00Z",
      "",
      null,
    ];
    for (const FinishedAt of others) expect(at(FinishedAt)).toBe(true);
    const deleted = booking("a", "x", { Deleted: true });
    expect(isLive(deleted, new Date(NOON))).toBe(false);
  });

  it("prefers a live booking, and still finds a deleted one", async () => {
    const deleted = booking("d", "GL-12", { Deleted: true });
    expect(await foundIn([deleted, booking("live", "GL-12")])).toBe("live");
    expect(await foundIn([deleted])).toBe("d");
  });

  it("asks for the center's dates, with an hour to spare around midnight", async () => {
    expect((await find([], NOON)).asked).toEqual([{ Date: "2026-12-23", Days: 1 }]);
    // 00:30 in Bethlehem on the 24th.
    expect((await find([], "2026-12-23T22:30:00Z")).asked).toEqual([
      { Date: "2026-12-23", Days: 2 },
    ]);
    expect((await find([], NOON, "2026-12-25T10:00:00Z")).asked).toEqual([
      { Date: "2026-12-23", Days: 2 },
      { Date: "2026-12-25", Days: 1 },
    ]);
  });

  it("refuses an empty code, a backwards window and a very long one", async () => {
    const refused = { ok: false, error: { kind: "validation" } };
    expect((await find([], NOON, NOON, " ")).result).toMatchObject(refused);
    expect((await find([], NOON, "2026-12-20T10:00:00Z")).result).toMatchObject(refused);
    expect((await find([], NOON, "2027-12-20T10:00:00Z")).result).toMatchObject(refused);
  });

  it("does not say that it is not there when a booking could not be read", async () => {
    const answers = (Bookings: GgLeapBooking[]) =>
      (async () => ({ ok: true, data: { Bookings }, leftOut: 1 })) as unknown as Call;
    const window = { from: new Date(NOON), to: new Date(NOON) };
    const options = { priority: "background" } as const;
    expect(await findBookingByCode(answers([]), "GL-12", window, options)).toMatchObject({
      ok: false,
      error: { kind: "server" },
    });
    const there = answers([booking("n", "GL-12")]);
    expect(await findBookingByCode(there, "GL-12", window, options)).toMatchObject({
      data: { BookingUuid: "n" },
    });
  });

  it("says it does not know when a look fails", async () => {
    const call = (async () => refuse("rate_limited", "full")) as unknown as Call;
    const window = { from: new Date(NOON), to: new Date(NOON) };
    const answer = await findBookingByCode(call, "GL-12", window, { priority: "background" });
    expect(answer).toMatchObject({ ok: false, error: { kind: "rate_limited" } });
  });
});
