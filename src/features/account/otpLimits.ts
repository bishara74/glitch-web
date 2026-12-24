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

function key(scope: string, subject: string) {
  const digest = createHmac("sha256", serverEnv().JOB_SECRET)
    .update(scope)
    .update("\0")
    .update(subject)
    .digest("hex");
  return `whatsapp-otp:${scope}:${digest}`;
}

/** Share the abuse budget without changing the explicit number passed to the Auth provider. */
function numberForLimit(phone: string) {
  return phone.replace(/^\+(?:970|972)(5\d{8})$/, "local:$1");
}

export function otpLimits(signal: AbortSignal) {
  const client = adminClient(signal);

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
    sendFrom: (ip: string) => hit(key("send-ip", ip), 12),

    async reserveDelivery(phone: string) {
      const number = key("send-phone", numberForLimit(phone));
      // Each DB slot holds one timestamp. Concurrent sends can claim at most three slots.
      for (const index of [1, 2, 3]) {
        const slot = `${number}:${index}`;
        const started = performance.now();
        if (!(await hit(slot, 1))) continue;
        let released = false;
        return async () => {
          // A zero-window, zero-limit hit drops only this slot's timestamp. Dispatch at most once
          // and before the 10-minute slot could be claimed again, even if the action timer ran late.
          // Keep the Data API's server-side statement timeout below the reservation window as well.
          if (released || performance.now() - started >= OTP_DEADLINE_MS) return;
          released = true;
          await hit(slot, 0, "0 seconds").catch(() => undefined);
        };
      }
    },

    async verify(phone: string, ip: string) {
      return (
        (await hit(key("verify-ip", ip), 30)) &&
        (await hit(key("verify-phone", numberForLimit(phone)), 8))
      );
    },
  };
}
