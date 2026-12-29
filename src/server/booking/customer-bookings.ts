import "server-only";
import type { CustomerRequest } from "./customer-request";

/** Stub until be/T-032-cancel is merged. */
export async function customerBookings(): Promise<
  | {
      status: "ready";
      isSignedIn: boolean;
      upcoming: CustomerRequest[];
      past: CustomerRequest[];
      cutoffMinutes: number;
      asOf: string;
    }
  | { status: "signed_out" }
  | { status: "unavailable" }
> {
  return { status: "unavailable" };
}
