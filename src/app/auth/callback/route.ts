import type { Session, User } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { defaultLocale } from "@/i18n/locales";
import { serverEnv } from "@/lib/env";
import { safePath } from "@/lib/safe-path";
import { withDeadline } from "@/server/db/deadline";
import { isGoogleSession } from "@/server/db/google-session";
import { promoteListedOwner } from "@/server/db/owners";
import { currentUser, userClient } from "@/server/db/server";

/** Always to our own site, whatever host the request claims to come through. */
function redirectTo(path: string): NextResponse {
  const response = NextResponse.redirect(new URL(path, serverEnv().NEXT_PUBLIC_SITE_URL));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

/**
 * Back to where the person was, with `?sign_in=failed` for that page to explain. Without a page it
 * is `/`, which the proxy sends on to the home page in the language they chose.
 */
function failed(next: string | undefined): NextResponse {
  const url = new URL(next ?? "/", serverEnv().NEXT_PUBLIC_SITE_URL);
  url.searchParams.set("sign_in", "failed");
  return redirectTo(url.pathname + url.search + url.hash);
}

/** The person the code belongs to, or undefined when it can't be used. Sets the session cookies. */
async function exchange(code: string): Promise<{ user: User; session: Session } | undefined> {
  try {
    return await withDeadline(5000, async (signal) => {
      const client = await userClient(signal);
      // Works only in the browser that began the sign-in: its cookie holds the code's other half.
      const { data, error } = await client.auth.exchangeCodeForSession(code);
      if (!error && data.user && data.session) return data;
    });
  } catch {
    return undefined;
  }
}

/** Where every sign-in method ends: trades the one-time code for a session. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = request.nextUrl;
  const next = safePath(searchParams.get("next"));
  const code = searchParams.get("code");
  // No code when the person pressed Cancel at Google.
  if (!code) return failed(next);

  const exchanged = await exchange(code);
  if (!exchanged) return failed(next);
  const { user, session } = exchanged;
  if (serverEnv().OWNER_EMAILS.includes(user.email?.toLowerCase() ?? "")) {
    const google = await withDeadline(3000, async (signal) =>
      isGoogleSession(await userClient(signal), user, session.access_token),
    ).catch(() => false);
    if (google) await promoteListedOwner(user);
  }

  // The code is spent and the person is signed in, so nothing after this may fail the request.
  const locale = next ? undefined : (await currentUser().catch(() => null))?.locale;
  return redirectTo(next ?? `/${locale ?? defaultLocale}`);
}
