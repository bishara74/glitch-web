import type { CreateBookingInput, CreateBookingResult } from "./createBookingTypes";

export type DetailsField = "name" | "phone" | "username" | "password";

/** What the details screen sends. Who is booking is not in here: the server takes it from the session. */
export type DetailsInput = CreateBookingInput & {
  name: string;
  phone: string;
  /** "Send me the confirmation and reminder on WhatsApp". */
  whatsapp: boolean;
  /** Null only when `needsLogin` was false. */
  login: { username: string; password: string } | null;
  locale: "ar" | "en";
  /**
   * The `id` of the account that the screen showed. Null when it showed nobody, left out when it was
   * unsure. Only compared with the session.
   */
  account?: string | null;
};

export type DetailsResult =
  | CreateBookingResult
  /** Shown at the fields, in this order. */
  | { ok: false; reason: "invalid_details"; fields: DetailsField[]; stations: [] }
  /** Somebody is signed in, and it is not who the screen showed. Surely not sent. */
  | { ok: false; reason: "account_changed"; stations: [] };

export type HoldResult =
  { ok: true; expiresAt: string } | Extract<CreateBookingResult, { ok: false }>;

/** What the server knows when the screen opens. */
export type DetailsStart = {
  /**
   * Null: nobody is signed in, or see `unsure`. `id` is the profile's, and `label` the email address
   * or the phone they signed in with.
   */
  signedIn: { id: string; label: string; name: string | null; phone: string | null } | null;
  /** False when the account already has a ggLeap user: the PC login block is not shown. */
  needsLogin: boolean;
  /** The account could not be read, so somebody may be signed in all the same. */
  unsure?: true;
};
