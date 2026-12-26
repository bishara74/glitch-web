import type { DecisionResult } from "./decision-result";
import type { BookingRequest } from "./requests";

/** From here on the card says the time is running out. */
export const soonSeconds = 5 * 60;

export function secondsLeft(expiresAt: string, now: Date): number {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - now.getTime()) / 1000));
}

/** 27:05 */
export function formatLeft(seconds: number): string {
  const rest = String(seconds % 60).padStart(2, "0");
  return `${Math.floor(seconds / 60)}:${rest}`;
}

/** After these the request no longer waits, so its buttons go. */
const finals: DecisionResult[] = [
  "confirmed",
  "sending",
  "failed",
  "refused",
  "in_ggleap",
  "already_decided",
  "expired",
];
export const isFinal = (result: DecisionResult | undefined) =>
  result !== undefined && finals.includes(result);

export const isProblem = (result: DecisionResult) =>
  !["confirmed", "sending", "refused", "in_ggleap", "noted"].includes(result);

/** Every card on screen, including those that stopped waiting. The one that runs out first leads. */
export function inOrder(cards: Iterable<BookingRequest>): BookingRequest[] {
  return [...cards].sort(
    (a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt) || a.id.localeCompare(b.id),
  );
}
