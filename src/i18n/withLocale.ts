import { type NextRequest, NextResponse } from "next/server";
import { defaultLocale, isLocale, localeCookieName } from "./locales";

/**
 * Puts the language in front of an address that has none: the one the reader chose with the
 * switch, otherwise Arabic. The browser's language is not a choice, so it is not used.
 */
export function withLocale(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  const [, first = ""] = url.pathname.split("/");
  if (isLocale(first)) return NextResponse.next({ request });

  const chosen = request.cookies.get(localeCookieName)?.value ?? "";
  const locale = isLocale(chosen) ? chosen : defaultLocale;
  url.pathname = url.pathname === "/" ? `/${locale}` : `/${locale}${url.pathname}`;
  return NextResponse.redirect(url);
}
