import { type NextRequest, NextResponse } from "next/server";
import { withLocale } from "./i18n/withLocale";

/* T-007 passes this response on: `return refreshSession(request, withLocale(request))`. */
export function proxy(request: NextRequest): NextResponse {
  return withLocale(request);
}

export const config = {
  // Not /api, /auth, the short links under /b, Next's own files, or anything with a file ending.
  matcher: ["/((?!(?:api|auth|b)(?:/|$)|_next/|_vercel/|.*\\.[^/]+$).*)"],
};
