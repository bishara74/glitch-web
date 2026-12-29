import type { cancelMyBooking } from "@/features/account/bookingActions";
import type { customerBookings } from "@/server/booking/customer-bookings";

export type BookingsAnswer = Awaited<ReturnType<typeof customerBookings>>;
export type ReadyBookings = Extract<BookingsAnswer, { status: "ready" }>;

export type CancelResult = Awaited<ReturnType<typeof cancelMyBooking>>;
export type Cancel = (id: string) => Promise<CancelResult>;

/** Why a try to cancel did not end in "cancelled". `unknown`: it may have. */
export type Problem =
  "too_late" | "not_cancellable" | "not_found" | "too_many_requests" | "unknown";
