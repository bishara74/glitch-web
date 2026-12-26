import "server-only";
import { isIP } from "node:net";
import { z } from "zod";
import { serverEnv } from "@/lib/env";

const outcome = z.object({
  success: z.literal(true),
  hostname: z.string(),
  action: z.literal("account-otp"),
});
const isLoopback = (hostname: string) => ["localhost", "127.0.0.1", "[::1]"].includes(hostname);

export async function verifyCaptcha(token: string, ip: string, signal: AbortSignal) {
  const env = serverEnv();
  if (!env.TURNSTILE_SECRET_KEY) return false;
  const site = new URL(env.NEXT_PUBLIC_SITE_URL);
  const supabase = new URL(env.NEXT_PUBLIC_SUPABASE_URL);
  const localStandIn =
    env.VERCEL_ENV !== "production" && isLoopback(site.hostname) && isLoopback(supabase.hostname);
  const endpoint = localStandIn
    ? new URL("/turnstile/siteverify", supabase)
    : "https://challenges.cloudflare.com/turnstile/v0/siteverify";
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
  if (isIP(ip)) body.set("remoteip", ip);
  try {
    const response = await fetch(endpoint, { method: "POST", body, signal, redirect: "error" });
    if (!response.ok) return false;
    return outcome.safeParse(await response.json()).data?.hostname === site.hostname;
  } catch {
    return false;
  }
}
