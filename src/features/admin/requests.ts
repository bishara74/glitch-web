import "server-only";
import { z } from "zod";
import { readForStaff, type Client } from "./data";
import { requestRefusals } from "./decision-result";
import { timestamp } from "./inventory";

const time = z.iso.datetime({ offset: true }).transform((text) => new Date(text).toISOString());

const base = {
  id: z.uuid(),
  code: z.string(),
  customer_name: z.string(),
  customer_locale: z.enum(["ar", "en"]).default("ar"),
  whatsapp_opt_in: z.boolean().nullable().default(null),
  starts_at: time,
  ends_at: time,
};

const waitingRequest = z
  .object({
    ...base,
    customer_phone: z.string(),
    phone_verified: z.boolean(),
    device: z.enum(["pc", "ps5", "race"]),
    stations: z.array(z.object({ id: z.string(), label: z.string() })),
    zone: z.object({ ar: z.string(), en: z.string() }),
    controllers: z.int().nullable(),
    requested_at: time,
    expires_at: time,
    lookalike: z.guid().nullable(),
    clash: z.boolean(),
    paused_until: time.nullable().default(null),
  })
  .transform((row) => ({
    id: row.id,
    code: row.code,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    /** The account has verified this very number. Never true without an account. */
    phoneVerified: row.phone_verified,
    /** The account of this number, or the customer's own, is paused until then. Staff only. */
    pausedUntil: row.paused_until,
    customerLocale: row.customer_locale,
    /** Null: never asked. False: they don't want messages. */
    whatsappOptIn: row.whatsapp_opt_in,
    device: row.device,
    stations: row.stations,
    zone: row.zone,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    controllers: row.controllers,
    requestedAt: row.requested_at,
    /** In the past while we look in ggLeap a last time. It can't be confirmed here any more then. */
    expiresAt: row.expires_at,
    /** A booking in ggLeap on exactly these seats and times. Staff must say whether it is the same. */
    lookalike: row.lookalike,
    /** Another live booking in ggLeap is on one of the seats at that time. False while `lookalike` asks. */
    clash: row.clash,
  }));

const decidedRequest = z
  .object({
    ...base,
    customer_phone: z.string().default(""),
    login: z.enum(["preparing", "ready", "name_taken", "failed"]).nullable().default(null),
    station_labels: z.array(z.string()),
    outcome: z.enum(["sending", "confirmed", "refused", "expired", "cancelled", "failed"]),
    refusal_reason: z.enum(requestRefusals).nullable(),
    decided_by: z.string().nullable(),
    in_ggleap: z.boolean(),
    decided_at: time,
  })
  .transform((row) => ({
    id: row.id,
    code: row.code,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    customerLocale: row.customer_locale,
    /** Null: never asked. False: they don't want messages. */
    whatsappOptIn: row.whatsapp_opt_in,
    /** The ggLeap account that was asked for with it. Null when none was, or nobody said yes. */
    login: row.login,
    stationLabels: row.station_labels,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    outcome: row.outcome,
    refusalReason: row.refusal_reason,
    /** Their name. Null when nobody here decided, or their account has no name or is gone. */
    decidedBy: row.decided_by,
    /** Confirmed by being entered in ggLeap. */
    inGgleap: row.in_ggleap,
    decidedAt: row.decided_at,
  }));

/** What `requests_page` answers. All times are ISO texts in UTC. */
export const requestsData = z
  .object({
    as_of: time,
    utc_offset_minutes: z.int().nullable(),
    waiting: z.array(waitingRequest),
    recent: z.array(decidedRequest),
  })
  .transform((row) => ({
    /** The one that runs out first comes first. */
    waiting: row.waiting,
    /** Of the last 24 hours, at most 20, the latest first. */
    recent: row.recent,
    asOf: row.as_of,
    utcOffsetMinutes: row.utc_offset_minutes,
  }));

export type BookingRequest = z.output<typeof waitingRequest>;
export type DecidedRequest = z.output<typeof decidedRequest>;
export type RequestsData = z.output<typeof requestsData> & {
  /** When ggLeap was last read for the map. Null: never. */
  liveAt: string | null;
};

const mapStatus = z.object({ live_at: timestamp.nullable() });

async function readRequests(client: Client): Promise<RequestsData> {
  const [page, status] = await Promise.all([
    client.rpc("requests_page").throwOnError(),
    client.from("map_status").select("live_at").single().throwOnError(),
  ]);
  return { ...requestsData.parse(page.data), liveAt: mapStatus.parse(status.data).live_at };
}

export const requestsPageData = () => readForStaff(readRequests);
