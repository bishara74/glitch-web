import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { serverEnv } from "@/lib/env";
import { adminClient } from "@/server/db/admin";

const WINDOW = "10 minutes";
export const OTP_DEADLINE_MS = 10_000;

/** Trust Vercel's ingress header on Vercel. Local runs share one budget and ignore proxy headers. */
export function otpClientAddress(headers: Pick<Headers, "get">): string | undefined {
  if (process.env.VERCEL !== "1" && !process.env.VERCEL_ENV) return "unattributed";
  const ip = headers.get("x-vercel-forwarded-for")?.trim() ?? "";
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) === 6 && URL.canParse(`http://[${ip}]/`)) {
    return new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  }
}

export type OtpMethod = "email" | "whatsapp";

/** Keep the actual IP for Auth forwarding, while IPv6 clients share a local /64 budget. */
export function addressForLimit(ip: string) {
  if (isIP(ip) !== 6) return ip;
  const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  const [head, tail] = canonical.split("::");
  const prefix = head ? head.split(":") : [];
  const suffix = tail ? tail.split(":") : [];
  const groups = [
    ...prefix,
    ...Array<string>(8 - prefix.length - suffix.length).fill("0"),
    ...suffix,
  ];
  if (groups.slice(0, 5).every((group) => group === "0") && groups[5] === "ffff") {
    const high = Number.parseInt(groups[6] ?? "0", 16);
    const low = Number.parseInt(groups[7] ?? "0", 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

function key(method: OtpMethod | "account", scope: string, subject: string) {
  const digest = createHmac("sha256", serverEnv().JOB_SECRET)
    .update(`${method}:${scope}`)
    .update("\0")
    .update(subject)
    .digest("hex");
  return `${method}-otp:${scope}:${digest}`;
}

/** Share the abuse budget without changing the explicit number passed to the Auth provider. */
function numberForLimit(phone: string) {
  return phone.replace(/^\+(?:970|972)(5\d{8})$/, "local:$1");
}

export function otpLimits(signal: AbortSignal, method: OtpMethod = "whatsapp") {
  const client = adminClient(signal);
  const limitKey = (scope: string, subject: string) => key(method, scope, subject);
  const recipientKey = (scope: string, recipient: string) =>
    method === "email"
      ? limitKey(`${scope}-email`, recipient)
      : limitKey(`${scope}-phone`, numberForLimit(recipient));

  async function hit(p_key: string, p_limit: number, p_window = WINDOW) {
    signal.throwIfAborted();
    const { data, error } = await client
      .rpc("hit_rate_limit", { p_key, p_limit, p_window })
      .retry(false);
    signal.throwIfAborted();
    if (error || typeof data !== "boolean") throw new Error("Could not check WhatsApp code limits");
    return data;
  }

  return {
    async sendFrom(ip: string) {
      return (
        (await hit(key("account", "send-ip", addressForLimit(ip)), 12)) &&
        (await hit(key("account", "send-site", "site"), 300))
      );
    },

    async reserveDelivery(phone: string) {
      const number = recipientKey("send", phone);
      // Each DB slot holds one timestamp. Concurrent sends can claim at most three slots.
      for (const index of [1, 2, 3]) {
        const slot = `${number}:${index}`;
        if (await hit(slot, 1)) return true;
      }
      return false;
    },

    async verify(recipient: string, ip: string, challenge: string) {
      const address = addressForLimit(ip);
      return (
        (await hit(key("account", "verify-ip", address), 30)) &&
        (await hit(limitKey("verify-challenge", challenge), 5)) &&
        (await hit(
          limitKey("verify-pair", JSON.stringify([recipientKey("verify", recipient), address])),
          8,
        )) &&
        (await hit(recipientKey("verify", recipient), 20)) &&
        (await hit(key("account", "verify-site", "site"), 1000))
      );
    },
  };
}
