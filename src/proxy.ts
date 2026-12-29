import { type NextRequest, NextResponse } from "next/server";
import { brokenAddress, isBroken, withLocale } from "./i18n/withLocale";
import { introduceBrowser } from "./server/booking/browser-cookie";
import { refreshSession } from "./server/db/session";

/* Addresses without a language: the API, sign-in, the short links and files. */
const noLanguage = /^\/(?:api|auth|b)(?:\/|$)|^\/_(?:next|vercel)\/|\.[^/]+$/;

/* Every page gets its session renewed, and the details screen gives the browser its secret or renews it. The addresses of noLanguage pass with their cookies untouched. */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  if (isBroken(pathname)) {
    return noLanguage.test(pathname)
      ? new NextResponse("Not found", { status: 404 })
      : brokenAddress(request);
  }
  if (noLanguage.test(pathname)) return NextResponse.next();
  const response = await refreshSession(request, withLocale(request));
  introduceBrowser(request, response);
  return response;
}

export const config = {
  matcher: [
    // All but the addresses of noLanguage. Next.js reads this list as text, so it repeats them.
    "/((?!(?:api|auth|b)(?:/|$)|_next/|_vercel/|.*\\.[^/]+$).*)",
    // Any address with a "%", to catch the broken ones.
    "/(.*%.*)",
  ],
};
