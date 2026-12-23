import { type NextRequest, NextResponse } from "next/server";
import { brokenAddress, isBroken, withLocale } from "./i18n/withLocale";

/* Addresses without a language: the API, sign-in, the short links and files. */
const noLanguage = /^\/(?:api|auth|b)(?:\/|$)|^\/_(?:next|vercel)\/|\.[^/]+$/;

/* T-007 passes the last response on: `return refreshSession(request, withLocale(request))`. */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (isBroken(pathname)) {
    return noLanguage.test(pathname)
      ? new NextResponse("Not found", { status: 404 })
      : brokenAddress(request);
  }
  if (noLanguage.test(pathname)) return NextResponse.next();
  return withLocale(request);
}

export const config = {
  matcher: [
    // All but the addresses of noLanguage. Next.js reads this list as text, so it repeats them.
    "/((?!(?:api|auth|b)(?:/|$)|_next/|_vercel/|.*\\.[^/]+$).*)",
    // Any address with a "%", to catch the broken ones.
    "/(.*%.*)",
  ],
};
