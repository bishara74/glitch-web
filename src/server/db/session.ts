import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import { sessionConnection } from "./connection";
import { guardSession, withDeadline } from "./deadline";

/**
 * Renews the session when it is about to run out, and puts the new cookies on the response it is
 * given. For the proxy, because a page can't set cookies. The page of the same request sees the
 * renewed session. A route handler does not: it still reads the cookies the browser sent.
 * A visitor without a session costs no call to Supabase. When Supabase can't be reached in time the
 * page is shown anyway, and the session is left as it was.
 */
export async function refreshSession(
  request: NextRequest,
  response: NextResponse,
): Promise<NextResponse> {
  try {
    await withDeadline(3000, (signal) => renew(request, response, signal));
  } catch (error) {
    console.error("Session not renewed:", error instanceof Error ? error.message : "unknown");
  }
  return response;
}

async function renew(
  request: NextRequest,
  response: NextResponse,
  signal: AbortSignal,
): Promise<void> {
  const { url, key, cookieOptions } = sessionConnection();
  const guard = guardSession(signal);
  const client = createServerClient(url, key, {
    cookieOptions,
    global: { fetch: guard.fetch },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(changes, headers) {
        if (guard.mustKeepCookies()) return;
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
}
