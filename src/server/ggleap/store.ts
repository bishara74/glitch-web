import "server-only";
import { z } from "zod";
import { adminClient } from "@/server/db/admin";
import { ggleapErrorKinds, type GgleapErrorKind } from "./errors";
import type { EndpointName } from "./schemas";

export type Priority = "interactive" | "background";

/** What all copies of our server share. Every function throws when the database is out of reach. */
export type GgleapStore = {
  acquireToken(lease: string, rejected?: string): Promise<TokenAnswer>;
  saveToken(lease: string, jwt: string): Promise<void>;
  /** `null` when nothing was sent: the next caller may then sign in at once. */
  releaseToken(lease: string, failure: GgleapErrorKind | null): Promise<void>;
  takeCall(endpoint: EndpointName, priority: Priority): Promise<CallAnswer>;
  pause(reason: "rate_limited" | "quota_exhausted"): Promise<Date>;
};

const time = z.union([z.date(), z.string().transform((text) => new Date(text))]);

/** The rows of `gg_acquire_token` and `gg_take_call`. */
export const tokenAnswer = z.discriminatedUnion("verdict", [
  z.object({ verdict: z.literal("use"), jwt: z.string() }),
  z.object({ verdict: z.literal("renew"), jwt: z.string().nullable() }),
  z.object({ verdict: z.literal("wait") }),
  z.object({ verdict: z.literal("failed"), failure: z.enum(ggleapErrorKinds), retry_at: time }),
]);
export type TokenAnswer = z.output<typeof tokenAnswer>;

export const callAnswer = z.discriminatedUnion("verdict", [
  z.object({ verdict: z.literal("ok") }),
  z.object({ verdict: z.enum(["rate_limited", "quota_exhausted"]), retry_at: time }),
]);
export type CallAnswer = z.output<typeof callAnswer>;

const DATABASE_TIMEOUT = 5000;

/** The store over the Data API, through the functions of 0002_gg_private.sql. */
export function databaseStore(): GgleapStore {
  const db = adminClient();
  const signal = () => AbortSignal.timeout(DATABASE_TIMEOUT);

  return {
    async acquireToken(lease, rejected) {
      const { data } = await db
        .rpc("gg_acquire_token", { p_lease: lease, p_rejected: rejected })
        .abortSignal(signal())
        .single()
        .throwOnError();
      return tokenAnswer.parse(data);
    },
    async saveToken(lease, jwt) {
      await db
        .rpc("gg_save_token", { p_lease: lease, p_jwt: jwt })
        .abortSignal(signal())
        .throwOnError();
    },
    async releaseToken(lease, failure) {
      await db
        .rpc("gg_release_token", { p_lease: lease, p_failure: failure ?? undefined })
        .abortSignal(signal())
        .throwOnError();
    },
    async takeCall(endpoint, priority) {
      const { data } = await db
        .rpc("gg_take_call", { p_endpoint: endpoint, p_priority: priority })
        .abortSignal(signal())
        .single()
        .throwOnError();
      return callAnswer.parse(data);
    },
    async pause(reason) {
      const { data } = await db
        .rpc("gg_pause", { p_reason: reason })
        .abortSignal(signal())
        .throwOnError();
      return time.parse(data);
    },
  };
}
