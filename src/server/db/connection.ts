import "server-only";
import { serverEnv } from "@/lib/env";

/** What the clients that act for a signed-in person share. */
export function sessionConnection() {
  const env = serverEnv();
  return {
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    key: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    cookieOptions: {
      // Only our server reads the session. The library's default lets page scripts read it.
      httpOnly: true,
      secure: env.NEXT_PUBLIC_SITE_URL.startsWith("https:"),
      sameSite: "lax",
      path: "/",
    } as const,
  };
}
