import "server-only";
import { z } from "zod";
import { adminClient } from "@/server/db/admin";
import type { Json } from "@/server/db/types.gen";

/** What `claim_login` in 0013_guest_requests.sql gives. Ours alone until it is settled. */
export const loginTask = z
  .object({
    booking_id: z.uuid(),
    claim: z.uuid(),
    idempotency_key: z.uuid(),
    username: z.string(),
    /** As login-secret.ts locked it. */
    password: z.string(),
    /** A create of ours went out, and nobody knows what became of it. */
    tried: z.boolean(),
    /** From the turn before: the name is nobody's, or it is there and ours. */
    answer: z.enum(["free", "there"]).nullable(),
    /** Out of time: only find out whether ggLeap has it. */
    look_only: z.boolean(),
    customer_name: z.string().nullable(),
    customer_phone: z.string().nullable(),
    /** The customer's account does not know its ggLeap user yet. */
    wants_id: z.boolean(),
  })
  .transform((row) => ({
    bookingId: row.booking_id,
    claim: row.claim,
    idempotencyKey: row.idempotency_key,
    username: row.username,
    lockedPassword: row.password,
    tried: row.tried,
    answer: row.answer,
    lookOnly: row.look_only,
    customerName: row.customer_name ?? "",
    customerPhone: row.customer_phone,
    wantsId: row.wants_id,
  }))
  .nullable();
export type LoginTask = NonNullable<z.output<typeof loginTask>>;

/** What `settle_login` takes. Its comment there says what each kind means. */
export type LoginResult = { error?: string } & (
  | { kind: "made" | "found"; user_uuid?: string }
  | { kind: "taken" | "refused" | "free" | "there" }
  | { kind: "retry"; tried: boolean; not_sent?: boolean; retry_at?: string }
);

export type LoginsStore = {
  claim(signal: AbortSignal): Promise<LoginTask | null>;
  /** Right before the create. False: don't send it. */
  goesOut(task: LoginTask, signal: AbortSignal): Promise<boolean>;
  settle(task: LoginTask, result: LoginResult, signal: AbortSignal): Promise<void>;
};

/** The store over the Data API. */
export const databaseLoginsStore: LoginsStore = {
  async claim(signal) {
    const { data } = await adminClient(signal).rpc("claim_login").throwOnError();
    return loginTask.parse(data);
  },
  async goesOut({ bookingId, claim }, signal) {
    const { data } = await adminClient(signal)
      .rpc("login_goes_out", { p_booking_id: bookingId, p_claim: claim })
      .throwOnError();
    return z.boolean().parse(data);
  },
  async settle({ bookingId, claim }, result, signal) {
    await adminClient(signal)
      .rpc("settle_login", { p_booking_id: bookingId, p_claim: claim, p_result: result as Json })
      .throwOnError();
  },
};
