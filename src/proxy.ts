import { NextResponse, type NextRequest } from "next/server";
import { refreshSession } from "@/server/db/session";

// T-004 adds the language handling: its response goes in where `NextResponse.next()` is now.
export function proxy(request: NextRequest): Promise<NextResponse> {
  return refreshSession(request, NextResponse.next());
}

export const config = {
  // Pages, server actions and /auth. Not /api, which has no session, nor files.
  matcher: ["/((?!api/|_next/|.*\\.[a-z0-9]+$).*)"],
};
