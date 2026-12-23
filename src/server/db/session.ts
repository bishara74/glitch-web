import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import { sessionConnection } from "./connection";

/**
 * Renews the session when it is about to run out, and puts the new cookies on the response it is
 * given. For the proxy, because a page can't set cookies. Next.js shows cookies set here to the page
 * of the same request too. A visitor without a session costs no call to Supabase.
 */
export async function refreshSession(
  request: NextRequest,
  response: NextResponse,
): Promise<NextResponse> {
  const { url, key, cookieOptions } = sessionConnection();
  const client = createServerClient(url, key, {
    cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(changes, headers) {
        for (const { name, value, options } of changes) {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        }
        // They stop a shared cache from keeping one person's cookies for the next.
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });
  await client.auth.getClaims();
  return response;
}
