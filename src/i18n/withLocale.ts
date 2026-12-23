import { type NextRequest, NextResponse } from "next/server";
import { defaultLocale, isLocale, type Locale, localeCookieName } from "./locales";

/** The language in the address, or else the one chosen with the switch, or else Arabic. */
function localeFor(request: NextRequest, first: string): Locale {
  if (isLocale(first)) return first;
  const chosen = request.cookies.get(localeCookieName)?.value ?? "";
  // The browser's language is not a choice, so it is not used.
  return isLocale(chosen) ? chosen : defaultLocale;
}

function firstSegment(pathname: string): string {
  return pathname.split("/")[1] ?? "";
}

/** Puts the language in front of an address that has none. */
export function withLocale(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  const first = firstSegment(url.pathname);
  if (isLocale(first)) return NextResponse.next({ request });

  const locale = localeFor(request, first);
  url.pathname = url.pathname === "/" ? `/${locale}` : `/${locale}${url.pathname}`;
  return NextResponse.redirect(url);
}

/** True for an address such as /ar/%zz, which Next.js would answer with a 500. */
export function isBroken(pathname: string): boolean {
  try {
    decodeURIComponent(pathname);
    return false;
  } catch {
    return true;
  }
}

/**
 * Sends the reader to the 404 page in their language: no page has that address. Not a rewrite,
 * because Next.js would still decode the broken address and fail.
 */
export function brokenAddress(request: NextRequest): NextResponse {
  const locale = localeFor(request, firstSegment(request.nextUrl.pathname));
  return NextResponse.redirect(new URL(`/${locale}/not-found`, request.url));
}
