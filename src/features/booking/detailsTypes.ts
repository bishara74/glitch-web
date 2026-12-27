import type { CreateBookingInput, CreateBookingResult } from "./createBookingTypes";

export type DetailsField = "name" | "phone" | "username" | "password";

/** What the details screen sends. Who is signed in is not in here. */
export type DetailsInput = CreateBookingInput & {
  name: string;
  phone: string;
  /** "Send me the confirmation and reminder on WhatsApp". */
  whatsapp: boolean;
  /** Null only when `needsLogin` was false. */
  login: { username: string; password: string } | null;
  locale: "ar" | "en";
};

export type DetailsResult =
  | CreateBookingResult
  /** Shown at the fields, in this order. */
  | { ok: false; reason: "invalid_details"; fields: DetailsField[]; stations: [] };

export type HoldResult =
  | { ok: true; expiresAt: string }
  | Extract<CreateBookingResult, { ok: false }>;

/** What the server knows when the screen opens. */
export type DetailsStart = {
  /** Null: nobody is signed in. `label` is the email address or the phone they signed in with. */
  signedIn: { label: string; name: string | null; phone: string | null } | null;
  /** False when the account already has a ggLeap user: the PC login block is not shown. */
  needsLogin: boolean;
};
