import { z } from "zod";

/** A booking's code, as `private.new_booking_code` makes them. Typed in lower case it counts too. */
export const bookingCode = z
  .string()
  .regex(/^[A-HJ-NP-Z2-9]{6}$/i)
  .transform((text) => text.toUpperCase());
