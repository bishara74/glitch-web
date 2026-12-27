"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { lookForRequest } from "@/server/booking/look";
import { sendBookingNow } from "@/server/booking/send";
import { withDeadline } from "@/server/db/deadline";
import { currentUser, userClient } from "@/server/db/server";
import { requestRefusals, type DecisionResult } from "./decision-result";

const bookingId = z.uuid();
const decisionSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("confirm"), bookingId }),
  z.object({ decision: z.literal("refuse"), bookingId, reason: z.enum(requestRefusals) }),
  // Whether this booking of ggLeap is the customer's.
  z.object({ decision: z.enum(["same", "different"]), bookingId, ggleapBooking: z.guid() }),
]);
type Decision = z.output<typeof decisionSchema>;

/** What `decide_request` answers. */
const answerSchema = z.enum([
  "approved",
  "confirmed",
  "refused",
  "in_ggleap",
  "already_decided",
  "expired",
  "clash",
  "needs_answer",
  "noted",
  "changed",
  "forbidden",
  "invalid",
]);

/** For the audit log, where known. The host sets the address; what is no address is left out. */
async function caller() {
  const sent = await headers();
  const address = sent.get("x-real-ip") ?? sent.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = z.union([z.ipv4(), z.ipv6()]).safeParse(address);
  const device = sent.get("user-agent")?.slice(0, 500).toWellFormed();
  return { p_ip: ip.data, p_user_agent: device };
}

/** The database decides, as the signed-in person, and checks their role again itself. */
async function decide(decision: Decision) {
  const from = await caller();
  return withDeadline(5000, async (signal) => {
    const client = await userClient(signal);
    const { data } = await client
      .rpc("decide_request", {
        p_booking_id: decision.bookingId,
        p_decision: decision.decision,
        p_reason: decision.decision === "refuse" ? decision.reason : undefined,
        p_ggleap_booking: "ggleapBooking" in decision ? decision.ggleapBooking : undefined,
        ...from,
      })
      .throwOnError();
    return answerSchema.parse(data);
  });
}

/**
 * Staff confirm or refuse a customer's request, or say whether a booking of ggLeap is the same one.
 * Fields: `bookingId`, `decision`, and `reason` or `ggleapBooking` where the decision needs it.
 */
export async function decideRequest(
  _previous: DecisionResult | null,
  form: FormData,
): Promise<DecisionResult> {
  try {
    // Anybody can post here, so this comes first: only staff may cost ggLeap a call.
    const role = (await currentUser())?.role;
    if (role !== "staff" && role !== "owner") return "forbidden";
    const parsed = decisionSchema.safeParse({
      bookingId: form.get("bookingId"),
      decision: form.get("decision"),
      reason: form.get("reason"),
      ggleapBooking: form.get("ggleapBooking"),
    });
    if (!parsed.success) return "invalid";

    await lookForRequest(parsed.data.bookingId);
    const answer = await decide(parsed.data);
    let result: DecisionResult;
    if (answer === "approved") {
      const { status } = await sendBookingNow(parsed.data.bookingId);
      result =
        status === "requested" ? "needs_answer" : status === "pending_sync" ? "sending" : status;
    } else result = answer;
    refresh();
    return result;
  } catch (error) {
    console.error("Request not decided:", error instanceof Error ? error.name : "unknown");
    return "unavailable";
  }
}
