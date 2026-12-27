import { randomUUID } from "node:crypto";
import type { TestDatabase } from "@/server/db/testing/database";
import { bookingAnswer, holdAnswer } from "../answers";

/** Thursday 19 November 2026, 09:00 in Bethlehem (UTC+2): three hours before opening. */
export const morning = new Date("2026-11-19T07:00:00Z");
/** 20:00 to 22:00 that evening. */
export const evening = {
  startsAt: new Date("2026-11-19T18:00:00Z"),
  endsAt: new Date("2026-11-19T20:00:00Z"),
};
export const hour = 60 * 60 * 1000;

export type BookArguments = {
  key: string;
  stations: readonly (string | null)[] | null;
  startsAt: Date | string;
  endsAt: Date | string;
  name: string | null;
  phone: string | null;
  profile: string | null;
  controllers: number | null;
  hold: string | null;
};

/** A phone nobody else has, so that bookings of one test are of different customers. */
export const newPhone = () => `+97059${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;

const text = (time: Date | string) => (typeof time === "string" ? time : time.toISOString());

/** Links every station and removes what earlier tests of this file, or other files, left. */
export const cleanSlate = `
  delete from public.bookings;
  delete from public.station_occupancy;
  delete from public.station_live;
  delete from public.closures;
  update public.stations set ggleap_device_uuid = gen_random_uuid(), active = true;`;

/** The functions on a clock the test moves, as `private` has them. */
export function bookingCalls(db: TestDatabase) {
  const clock = { now: morning };

  async function book(changes: Partial<BookArguments> = {}) {
    const each: BookArguments = {
      key: randomUUID(),
      stations: ["pc-01"],
      ...evening,
      name: "Lina",
      phone: newPhone(),
      profile: null,
      controllers: null,
      hold: null,
      ...changes,
    };
    const { rows } = await db.admin<{ answer: unknown }>(
      `select private.book_stations($1::uuid, $2::text[], $3::timestamptz, $4::timestamptz,
         $5::text, $6::text, $7::uuid, $8::int, $9::uuid, $10::timestamptz) as answer`,
      [
        each.key,
        each.stations,
        text(each.startsAt),
        text(each.endsAt),
        each.name,
        each.phone,
        each.profile,
        each.controllers,
        each.hold,
        clock.now.toISOString(),
      ],
    );
    return bookingAnswer.parse(rows[0]?.answer);
  }

  /** Books, and gives the booking's id. For a test that is about what comes after. */
  async function booked(changes: Partial<BookArguments> = {}) {
    const answer = await book(changes);
    if (!answer.ok) throw new Error(`Not booked: ${answer.reason}`);
    return answer;
  }

  async function hold(
    key: string,
    stations: readonly string[],
    { startsAt, endsAt }: { startsAt: Date; endsAt: Date } = evening,
  ) {
    const { rows } = await db.admin<{ answer: unknown }>(
      `select private.hold_stations($1::uuid, $2::text[], $3::timestamptz, $4::timestamptz,
         $5::timestamptz) as answer`,
      [key, stations, text(startsAt), text(endsAt), clock.now.toISOString()],
    );
    return holdAnswer.parse(rows[0]?.answer);
  }

  async function cancel(
    booking: string,
    by: string,
    actor: string | null = null,
    reason: string | null = null,
  ) {
    const { rows } = await db.admin<{ answer: unknown }>(
      `select private.cancel_booking($1::uuid, $2::text, $3::uuid, $4::text, $5::timestamptz)
         as answer`,
      [booking, by, actor, reason, clock.now.toISOString()],
    );
    return bookingAnswer.parse(rows[0]?.answer);
  }

  /** What a person answers to a request. Without an actor: nobody is signed in. */
  async function decide(
    actor: string | null,
    booking: string,
    decision: string,
    reason: string | null = decision === "refuse" ? "other" : null,
    from: { ip?: string; device?: string; ggleap?: string } = {},
  ): Promise<string | undefined> {
    const { rows } = await db.admin<{ answer: string }>(
      `select private.decide_request($1::uuid, $2::uuid, $3, $4::public.request_refusal, $5, $6,
         $7::timestamptz, $8::uuid) as answer`,
      [
        actor,
        booking,
        decision,
        reason,
        from.ip ?? null,
        from.device ?? null,
        clock.now.toISOString(),
        from.ggleap ?? null,
      ],
    );
    return rows[0]?.answer;
  }

  /** Some member of staff says yes. */
  async function approve(booking: string) {
    const { id } = await db.createPerson("staff");
    const answer = await decide(id, booking, "confirm");
    if (answer !== "approved") throw new Error(`Not approved: ${answer}`);
  }

  /** "pc-01 booking", for everything in the lock. */
  async function occupied(): Promise<string[]> {
    const { rows } = await db.admin<{ line: string }>(
      `select station_id || ' ' || kind as line from public.station_occupancy
       order by station_id collate "C", during`,
    );
    return rows.map(({ line }) => line);
  }

  return { clock, book, booked, hold, cancel, decide, approve, occupied };
}

export const refused = (reason: string, stations: string[] = []) => ({
  ok: false,
  reason,
  stations,
});
