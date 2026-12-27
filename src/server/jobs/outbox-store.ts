import "server-only";
import { z } from "zod";
import { bookingStatuses } from "@/server/booking/answers";
import { adminClient } from "@/server/db/admin";
import type { Json } from "@/server/db/types.gen";
import type { BookingRow } from "./gg-booking";

const time = z.iso.datetime({ offset: true }).transform((text) => new Date(text));

/** One order of `claim_outbox` in 0010_booking_requests.sql. Ours alone until it is settled. */
const outboxTask = z
  .object({
    id: z.uuid(),
    claim: z.uuid(),
    /** Now, by the database. */
    at: time,
    op: z.enum(["create_booking", "delete_booking"]),
    reason: z.enum(["Other", "Canceled", "NoShow"]).nullable(),
    /** An earlier try may have landed. */
    look_first: z.boolean(),
    /** No more tries: only find out whether ggLeap has it. */
    look_only: z.boolean(),
    /** A create went out since staff said yes, so a copy that is not live may be ours. */
    create_tried: z.boolean(),
    /** Copies that were not live when we last heard of them. They are staff's. */
    known_dead: z.array(z.guid()),
    ggleap_booking_uuid: z.guid().nullable(),
    code: z.string(),
    starts_at: time,
    ends_at: time,
    // Empty for a booking made in ggLeap, which is never created there by us.
    customer_name: z.string().nullable(),
    customer_phone: z.string().nullable(),
    controllers: z.int().nullable(),
    whole_room: z.boolean(),
    ggleap_user_uuid: z.guid().nullable(),
    devices: z.array(
      z.object({
        station: z.string(),
        kind: z.enum(["pc", "ps5", "race"]),
        uuid: z.guid().nullable(),
      }),
    ),
  })
  .transform((row) => ({
    id: row.id,
    claim: row.claim,
    at: row.at,
    op: row.op,
    reason: row.reason ?? ("Other" as const),
    lookFirst: row.look_first,
    lookOnly: row.look_only,
    createTried: row.create_tried,
    knownDead: row.known_dead,
    ggleapUuid: row.ggleap_booking_uuid,
    code: row.code,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    customerName: row.customer_name ?? "",
    customerPhone: row.customer_phone,
    controllers: row.controllers,
    wholeRoom: row.whole_room,
    userUuid: row.ggleap_user_uuid,
    devices: row.devices,
  }));
export const outboxTasks = z.array(outboxTask);
export type OutboxTask = z.output<typeof outboxTask>;

/** A booking of ggLeap on our devices. `row` is null when we can't tell where it is. */
type Clash = { uuid: string; codes: string[]; devices: string[]; row: BookingRow | null };

/**
 * What `settle_outbox` takes. Its comment there says what each kind means. `no_create`: this
 * try made nothing in ggLeap, because it sent nothing or was clearly refused.
 */
export type TaskResult = { error?: string; no_create?: true } & (
  | { kind: "landed" | "gone"; uuid: string }
  | { kind: "refused"; clashes: Clash[] }
  | { kind: "invalid"; stations?: string[] }
  | { kind: "absent"; clashes?: Clash[] }
  | { kind: "deleted" }
  | { kind: "retry"; not_sent?: boolean; retry_at?: string }
);

/** What became of the booking. `stations`: those that ggLeap did not give. */
export const outboxOutcome = z.object({
  status: z.enum(bookingStatuses),
  stations: z.array(z.string()),
});
export type OutboxOutcome = z.output<typeof outboxOutcome>;

export type OutboxStore = {
  /** With `bookingId`: only the creation of that booking, also before it is due. */
  claim(limit: number, bookingId: string | null, signal: AbortSignal): Promise<OutboxTask[]>;
  settle(task: OutboxTask, result: TaskResult, signal: AbortSignal): Promise<OutboxOutcome>;
  outcome(bookingId: string, signal: AbortSignal): Promise<OutboxOutcome>;
};

/** The store over the Data API. */
export const databaseOutboxStore: OutboxStore = {
  async claim(limit, bookingId, signal) {
    const { data } = await adminClient(signal)
      .rpc("claim_outbox", { p_limit: limit, p_booking_id: bookingId ?? undefined })
      .throwOnError();
    return outboxTasks.parse(data);
  },
  async settle({ id, claim }, result, signal) {
    const { data } = await adminClient(signal)
      .rpc("settle_outbox", { p_id: id, p_claim: claim, p_result: result as Json })
      .throwOnError();
    return outboxOutcome.parse(data);
  },
  async outcome(bookingId, signal) {
    const { data } = await adminClient(signal)
      .rpc("booking_outcome", { p_booking_id: bookingId })
      .throwOnError();
    return outboxOutcome.parse(data);
  },
};
