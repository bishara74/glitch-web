import { createHmac, randomUUID } from "node:crypto";
import type { APIRequestContext, BrowserContext } from "@playwright/test";
import { testEnv } from "../test-env";
import type { StandInBooking } from "./booking-stand-in";

const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () =>
  Array.from({ length: 6 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");

/** What the database knows of this browser, made as `server/booking/browser.ts` makes it. */
export async function browserMark(context: BrowserContext): Promise<string> {
  const cookie = (await context.cookies()).find(({ name }) => name === "glitch-browser");
  if (!cookie) throw new Error("The browser has no cookie of ours yet");
  return createHmac("sha256", testEnv.JOB_SECRET)
    .update(`browser:mark\0${cookie.value}`)
    .digest("hex");
}

export async function addBooking(
  request: APIRequestContext,
  standIn: URL,
  owner: Pick<StandInBooking, "browser" | "email">,
) {
  const booking = { id: randomUUID(), code: newCode(), ...owner };
  await request.post(new URL("/_stand-in/booking", standIn).href, { data: booking });
  return booking;
}
