import type { NextRequest } from "next/server";
import { defaultLocale, isLocale, localeCookieName } from "@/i18n/locales";
import { bookingCode } from "@/server/booking/code";

/**
 * The short link of a booking. It looks nothing up and answers every code alike: the page it leads
 * to shows the booking only to its owner. A text that is no code is never repeated in the address.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
): Promise<Response> {
  const code = bookingCode.safeParse((await params).code);
  const chosen = request.cookies.get(localeCookieName)?.value ?? "";
  const locale = isLocale(chosen) ? chosen : defaultLocale;
  return new Response(null, {
    status: 307,
    headers: {
      Location: `/${locale}/book/done/${code.success ? code.data : "unknown"}`,
      "Cache-Control": "no-store",
    },
  });
}
