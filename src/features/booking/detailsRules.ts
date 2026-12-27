import { normalizeCodePhone } from "@/features/account/codeRecipient";
import type { DetailsField, DetailsInput } from "./detailsTypes";

/** What Postgres can't keep: a NUL, and half of a character. */
const unstorable = /[\0\p{Cs}]/u;

/** The fields with a mistake, in the order of the screen. The same in the browser and on the server. */
export function checkDetails(
  { name, phone, login }: Pick<DetailsInput, "name" | "phone" | "login">,
  needsLogin: boolean,
): DetailsField[] {
  const length = [...name.trim()].length;
  const wrong: Record<DetailsField, boolean> = {
    name: length < 1 || length > 100 || unstorable.test(name),
    phone: !/^\+[1-9][0-9]{6,14}$/.test(normalizeCodePhone(phone)),
    username: needsLogin && !/^[A-Za-z0-9._]{3,20}$/.test(login?.username ?? ""),
    password: needsLogin && !/^[^]{6,128}$/.test(login?.password ?? ""),
  };
  return (["name", "phone", "username", "password"] as const).filter((field) => wrong[field]);
}
