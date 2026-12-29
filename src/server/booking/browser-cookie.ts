import "server-only";
import { randomBytes } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";

/** 32 random bytes in base64url. */
const secretShape = /^[A-Za-z0-9_-]{43}$/;
const THIRTY_DAYS = 30 * 24 * 60 * 60;
/** The details screen, where a guest may send a request, in both languages. */
const detailsPage = /^\/(?:ar|en)\/book\/signup\/?$/;

const isSecure = () => serverEnv().NEXT_PUBLIC_SITE_URL.startsWith("https:");

/** With `__Host-` a browser takes it only from this very host, so no other one can plant it. */
export const browserCookieName = () => (isSecure() ? "__Host-glitch-browser" : "glitch-browser");
export const newSecret = () => randomBytes(32).toString("base64url");
export const validSecret = (value: string | undefined): string | null =>
  value !== undefined && secretShape.test(value) ? value : null;

export const browserCookieOptions = () =>
  ({
    httpOnly: true,
    secure: isSecure(),
    sameSite: "lax",
    path: "/",
    maxAge: THIRTY_DAYS,
  }) as const;

/**
 * Gives a new browser its secret with the details screen itself, before anything is sent, so that a
 * lost answer to the first request does not lose the secret too, and gives a known one its 30 days
 * again: every guest books through that page, and nothing else renews it. For the proxy. Not for an
 * action called from that page: it must see what the browser really kept.
 */
export function introduceBrowser(request: NextRequest, response: NextResponse): void {
  if (request.method !== "GET" || !detailsPage.test(request.nextUrl.pathname)) return;
  const secret = validSecret(request.cookies.get(browserCookieName())?.value) ?? newSecret();
  response.cookies.set(browserCookieName(), secret, browserCookieOptions());
}
