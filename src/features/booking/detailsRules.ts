/* The field rules of the details screen, the same in the browser and on the server. */
import { normalizeCodePhone } from "@/features/account/codeRecipient";
import type { DetailsField } from "./detailsTypes";

export interface DetailsValues {
  name: string;
  phone: string;
  username: string;
  password: string;
}

const rules: Record<DetailsField, (values: DetailsValues) => boolean> = {
  name: ({ name }) => name.trim().length >= 1 && name.trim().length <= 100,
  phone: ({ phone }) => /^\+[1-9][0-9]{6,14}$/.test(normalizeCodePhone(phone)),
  username: ({ username }) => /^[A-Za-z0-9._]{3,20}$/.test(username),
  password: ({ password }) => password.length >= 6 && password.length <= 128,
};

/** The fields that are wrong, in the order they are shown. */
export function checkDetails(values: DetailsValues, needsLogin: boolean): DetailsField[] {
  const fields: DetailsField[] = needsLogin
    ? ["name", "phone", "username", "password"]
    : ["name", "phone"];
  return fields.filter((field) => !rules[field](values));
}
