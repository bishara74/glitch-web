import "server-only";
import type { DetailsStart } from "@/features/booking/detailsTypes";

/** Who the details screen is for. It never throws; signed out when unsure. */
export async function detailsStart(): Promise<DetailsStart> {
  // Stand-in, until the server half of T-030 is here.
  return { signedIn: null, needsLogin: true };
}
