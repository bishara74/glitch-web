import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { addressForLimit } from "@/features/account/otpLimits";
import { serverEnv } from "@/lib/env";

/** 32 random bytes in base64url. */
const secretShape = /^[A-Za-z0-9_-]{43}$/;
const THIRTY_DAYS = 30 * 24 * 60 * 60;

/** What the database knows of a browser: never the secret, and not enough to make it again. */
export type Browser = { mark: string; holdKey: string };

const isSecure = () => serverEnv().NEXT_PUBLIC_SITE_URL.startsWith("https:");
/** With `__Host-` a browser takes it only from this very host, so no other one can plant it. */
const cookieName = () => (isSecure() ? "__Host-glitch-browser" : "glitch-browser");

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

async function readSecret(): Promise<string | null> {
  const secret = (await cookies()).get(cookieName())?.value ?? "";
  return secretShape.test(secret) ? secret : null;
}

/** This browser, or null when it has no secret of ours. For pages too. */
export async function thisBrowser(): Promise<Browser | null> {
  const secret = await readSecret();
  return secret ? browserOf(secret) : null;
}

/** This browser, with a secret for the next 30 days. Only in a server action. */
export async function rememberBrowser(): Promise<Browser> {
  const secret = (await readSecret()) ?? randomBytes(32).toString("base64url");
  (await cookies()).set(cookieName(), secret, {
    httpOnly: true,
    secure: isSecure(),
    sameSite: "lax",
    path: "/",
    maxAge: THIRTY_DAYS,
  });
  return browserOf(secret);
}

/** What the database keeps of an address, while a guest holds seats or waits. */
export const addressMark = (ip: string) =>
  digest("browser:address", addressForLimit(ip)).toString("hex");
