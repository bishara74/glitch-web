import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";
import type { OtpMethod } from "./otpLimits";

function signature(method: OtpMethod, recipient: string, issuance: string): Buffer {
  return createHmac("sha256", serverEnv().JOB_SECRET)
    .update(JSON.stringify(["otp-issuance-v1", method, recipient, issuance]))
    .digest();
}

export function issueChallenge(method: OtpMethod, recipient: string): string {
  const issuance = `${randomUUID()}.${Date.now() + 10 * 60_000}`;
  return `${issuance}.${signature(method, recipient, issuance).toString("hex")}`;
}

export function checkChallenge(method: OtpMethod, recipient: string, challenge: unknown) {
  if (typeof challenge !== "string" || challenge.length > 120) return;
  const match = /^([a-f\d-]{36})\.(\d{13})\.([a-f\d]{64})$/.exec(challenge);
  if (!match) return;
  const [, id, expiry, mac] = match;
  if (Number(expiry) <= Date.now()) return;
  if (timingSafeEqual(signature(method, recipient, `${id}.${expiry}`), Buffer.from(mac, "hex")))
    return id;
}
