import { NextResponse, type NextRequest } from "next/server";
import { defaultLocale } from "@/i18n/locales";
import { serverEnv } from "@/lib/env";
import { safePath } from "@/lib/safe-path";
import { promoteListedOwner } from "@/server/db/owners";
import { currentUser, userClient } from "@/server/db/server";

/** Always to our own site, whatever host the request claims to come through. */
function redirectTo(path: string): NextResponse {
  const response = NextResponse.redirect(new URL(path, serverEnv().NEXT_PUBLIC_SITE_URL));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

/** Back to where the person was, with `?sign_in=failed` for that page to explain. */
function failed(next: string | undefined): NextResponse {
  const url = new URL(next ?? `/${defaultLocale}`, serverEnv().NEXT_PUBLIC_SITE_URL);
  url.searchParams.set("sign_in", "failed");
  return redirectTo(url.pathname + url.search + url.hash);
}

/** Where every sign-in method ends: trades the one-time code for a session. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = request.nextUrl;
  const next = safePath(searchParams.get("next"));
  const code = searchParams.get("code");
  // No code when the person pressed Cancel at Google.
  if (!code) return failed(next);

  const client = await userClient();
  // Works only in the browser that began the sign-in: its cookie holds the other half of the code.
  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error) return failed(next);

  await promoteListedOwner(data.user);
  return redirectTo(next ?? `/${(await currentUser())?.locale ?? defaultLocale}`);
}
