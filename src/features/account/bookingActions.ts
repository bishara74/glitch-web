"use server";

/** Stub until be/T-032-cancel is merged. */
export async function cancelMyBooking(id: string): Promise<
  | { ok: true }
  | {
      ok: false;
      reason: "too_late" | "not_cancellable" | "not_found" | "too_many_requests" | "unavailable";
    }
> {
  void id;
  return { ok: false, reason: "unavailable" };
}
