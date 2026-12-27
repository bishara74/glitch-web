import "server-only";
import { createHmac } from "node:crypto";
import { addressForLimit } from "@/features/account/otpLimits";
import { serverEnv } from "@/lib/env";
import { adminClient } from "@/server/db/admin";

const WINDOW = "10 minutes";
const PER_CUSTOMER = 5;
/** Higher, because everybody in the center has the same address. */
const PER_ADDRESS = 20;

/** Who the requests are counted for: an account, or the phone (E.164) of a guest. */
export type Booker = { by: "account" | "phone"; value: string };

/** The table of limits never holds a phone or an address, only what our secret makes of them. */
function limitKey(scope: Booker["by"] | "ip", value: string): string {
  const digest = createHmac("sha256", serverEnv().JOB_SECRET)
    .update(`booking:${scope}\0${value}`)
    .digest("hex");
  return `booking:${scope}:${digest}`;
}

/**
 * Counts one booking request, and says whether it is within the limits. Throws when they can't be
 * read. The customer comes first: one who is over their own limit uses up nothing of the address.
 */
export async function countRequest(
  booker: Booker,
  ip: string,
  signal: AbortSignal,
): Promise<boolean> {
  const client = adminClient(signal);
  async function hit(p_key: string, p_limit: number): Promise<boolean> {
    const { data } = await client
      .rpc("hit_rate_limit", { p_key, p_limit, p_window: WINDOW })
      // A second try would count twice.
      .retry(false)
      .throwOnError();
    if (typeof data !== "boolean") throw new Error("No answer about the limit");
    return data;
  }
  return (
    (await hit(limitKey(booker.by, booker.value), PER_CUSTOMER)) &&
    (await hit(limitKey("ip", addressForLimit(ip)), PER_ADDRESS))
  );
}
