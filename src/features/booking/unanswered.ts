import { z } from "zod";
import type { CreateBookingInput } from "./createBookingTypes";
import { emptyIfForgotten, unansweredStorageName as name } from "./forgotten";

export type BookingChoice = Omit<CreateBookingInput, "idempotencyKey">;

/** A request nobody has answered for yet. This, and nothing else, is kept in the tab's storage. */
const schema = z.object({
  key: z.uuid(),
  /** When the press that got no answer was made. */
  at: z.number(),
  choice: z.object({
    stationIds: z.array(z.string()),
    startsAt: z.string(),
    endsAt: z.string(),
    controllers: z.int().nullable(),
  }),
});
export type Unanswered = z.output<typeof schema>;

/* Storage can be switched off or full. The page then knows only what it has in memory. */
export function readUnanswered(): Unanswered | null {
  emptyIfForgotten();
  try {
    return schema.parse(JSON.parse(window.sessionStorage.getItem(name) ?? "null"));
  } catch {
    return null;
  }
}

export function keepUnanswered(request: Unanswered | null): void {
  emptyIfForgotten();
  try {
    if (request) window.sessionStorage.setItem(name, JSON.stringify(request));
    else window.sessionStorage.removeItem(name);
  } catch {
    // Nothing to do: see above.
  }
}
