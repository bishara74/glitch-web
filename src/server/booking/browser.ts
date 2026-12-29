import "server-only";
import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { addressForLimit } from "@/features/account/otpLimits";
import { serverEnv } from "@/lib/env";
import { browserCookieName, browserCookieOptions, newSecret, validSecret } from "./browser-cookie";

/** What the database knows of a browser: never the secret, and not enough to make it again. */
export type Browser = { mark: string; holdKey: string };

const digest = (label: string, value: string) =>
  createHmac("sha256", serverEnv().JOB_SECRET).update(`${label}\0${value}`).digest();

function browserOf(secret: string): Browser {
  const bytes = digest("browser:hold", secret).subarray(0, 16);
  // The shape of a random uuid: version 4, variant 8.
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x40, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
  const holdKey = bytes
    .toString("hex")
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  return { mark: digest("browser:mark", secret).toString("hex"), holdKey };
}

const readSecret = async () => validSecret((await cookies()).get(browserCookieName())?.value);

/** This browser, or null when it has no secret of ours. For pages too. */
export async function thisBrowser(): Promise<Browser | null> {
  const secret = await readSecret();
  return secret ? browserOf(secret) : null;
}

/**
 * This browser, with a new secret if it sent none. Only in a server action. It never sets again what
 * the browser sent: the answer can arrive after "Remove from this browser", and would undo it.
 */
export async function rememberBrowser(): Promise<Browser> {
  const known = await readSecret();
  if (known) return browserOf(known);
  const secret = newSecret();
  (await cookies()).set(browserCookieName(), secret, browserCookieOptions());
  return browserOf(secret);
}

/**
 * This browser forgets its secret, and with it every booking made without an account. With the
 * options it was set with: a `__Host-` cookie is not taken back without them. Only in a server action.
 */
export async function forgetBrowser(): Promise<void> {
  (await cookies()).set(browserCookieName(), "", { ...browserCookieOptions(), maxAge: 0 });
}

/** What the database keeps of an address, while a guest holds seats or waits. */
export const addressMark = (ip: string) =>
  digest("browser:address", addressForLimit(ip)).toString("hex");
