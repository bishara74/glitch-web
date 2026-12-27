import { normalizeCodePhone } from "@/features/account/codeRecipient";
import type { DetailsField, DetailsInput } from "./detailsTypes";

/** Characters that change the direction of what stands around them, and two that nobody sees. */
const removed = /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c\ufeff\u200b]/g;
/** Line breaks, tabs and the like, a NUL too. */
const breaks = /[\p{Cc}\p{Zl}\p{Zp}]/gu;
const visible = /[^\s\p{Default_Ignorable_Code_Point}]/u;
/** Half of a character, which Postgres can't keep. */
const half = /\p{Cs}/u;

/**
 * The name as it is kept. A pasted name can carry characters that the customer can't see, so they are
 * cleaned and not refused. The joiners U+200C and U+200D stay, because names use them. Empty when
 * there is nothing to see.
 */
export function cleanName(name: string): string {
  const cleaned = name.replace(removed, "").replace(breaks, " ").replace(/\s+/g, " ").trim();
  return visible.test(cleaned) ? cleaned : "";
}

/** The fields with a mistake, in the order of the screen. The same in the browser and on the server. */
export function checkDetails(
  { name, phone, login }: Pick<DetailsInput, "name" | "phone" | "login">,
  needsLogin: boolean,
): DetailsField[] {
  const cleaned = cleanName(name);
  const length = [...cleaned].length;
  const wrong: Record<DetailsField, boolean> = {
    name: length < 1 || length > 100 || half.test(cleaned),
    phone: !/^\+[1-9][0-9]{6,14}$/.test(normalizeCodePhone(phone)),
    username: needsLogin && !/^[A-Za-z0-9._]{3,20}$/.test(login?.username ?? ""),
    password: needsLogin && !/^[^]{6,128}$/.test(login?.password ?? ""),
  };
  return (["name", "phone", "username", "password"] as const).filter((field) => wrong[field]);
}
