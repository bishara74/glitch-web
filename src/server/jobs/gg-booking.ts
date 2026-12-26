import { z } from "zod";
import { isFinished } from "@/server/ggleap/find-booking";
import type { GgLeapBooking } from "@/server/ggleap";

const MINUTE = 60_000;
/** What `new_booking_code` makes, at the start of a text: after it comes what a customer typed. */
const codeFirst = /^[A-HJ-NP-Z2-9]{6}(?![\p{L}\p{N}])/u;
/** Our own words in Metadata. Whatever else is there may be about a person. */
const ourWords = ["glitch_id", "controllers", "whole_room"];

/** Whatever may be a code of ours: where we write it in the name, or in Metadata if ggLeap returns it. */
export function bookingCodesIn({ Name, Metadata }: GgLeapBooking): string[] {
  const found = [Name, Metadata?.glitch_id ?? ""].flatMap((text) => codeFirst.exec(text) ?? []);
  return [...new Set(found)];
}

const row = z.object({
  uuid: z.guid(),
  device_uuids: z.array(z.guid()),
  minutes: z.int().min(1),
});

export type BookingRow = {
  uuid: string;
  starts_at: string;
  ends_at: string;
  device_uuids: string[];
  user_uuid: string | null;
  state: "live" | "finished" | "deleted";
  metadata: Record<string, string>;
  raw: Record<string, string | number | boolean | null>;
  codes: string[];
};

/** A row for `save_booking_sync`, without names or phones. `null`: we can't tell what it holds. */
export function bookingRow(booking: GgLeapBooking, now: Date): BookingRow | null {
  const parsed = row.safeParse({
    uuid: booking.BookingUuid.toLowerCase(),
    device_uuids: [...booking.Machines, ...booking.Consoles].map((id) => id.toLowerCase()),
    minutes: booking.Duration,
  });
  if (!parsed.success) return null;
  const { uuid, device_uuids, minutes } = parsed.data;
  const user = z.guid().safeParse(booking.UserUuid);
  const start = Date.parse(booking.Start);
  const ours = Object.entries(booking.Metadata ?? {}).filter(([name]) => ourWords.includes(name));
  return {
    uuid,
    // The lock counts whole minutes, so one that is begun belongs to the booking.
    starts_at: new Date(Math.floor(start / MINUTE) * MINUTE).toISOString(),
    ends_at: new Date(Math.ceil(start / MINUTE + minutes) * MINUTE).toISOString(),
    device_uuids: [...new Set(device_uuids)],
    user_uuid: user.success ? user.data.toLowerCase() : null,
    state: booking.Deleted ? "deleted" : isFinished(booking, now) ? "finished" : "live",
    metadata: Object.fromEntries(ours),
    raw: {
      Start: booking.Start,
      Duration: booking.Duration,
      ShouldLockPc: booking.ShouldLockPc,
      Deleted: booking.Deleted,
      FinishedAt: booking.FinishedAt ?? null,
    },
    codes: bookingCodesIn(booking),
  };
}
