import type { Locale } from "@/i18n/locales";
import { dayOf, formatDate, formatTime } from "@/i18n/format";
import type { Clock } from "@/lib/time";
import type ar from "../../../messages/ar.json";
import type { DecidedRequest } from "./requests";

/** "staffMessage" of both message files: the message is in the customer's language, not the page's. */
export type MessageWords = Record<Locale, (typeof ar)["staffMessage"]>;

/**
 * WhatsApp with the answer already written, for staff to send. Null when there is nothing to say
 * yet, or no number to say it to.
 */
export function whatsappLink(
  one: DecidedRequest,
  words: MessageWords,
  utcOffsetMinutes: number | null,
): string | null {
  const { outcome } = one;
  if (outcome !== "confirmed" && outcome !== "refused") return null;
  const digits = one.customerPhone.replace(/\D/g, "");
  if (!digits) return null;
  const own = words[one.customerLocale];
  const counted = own[one.stationLabels.length === 1 ? "one" : "many"];
  const clock: Clock = { utcOffsetMinutes };
  const start = new Date(one.startsAt);
  const values: Record<string, string> = {
    name: one.customerName,
    day: formatDate(dayOf(start, clock), one.customerLocale),
    start: formatTime(start, clock),
    end: formatTime(new Date(one.endsAt), clock),
    seats: one.stationLabels.join(own.seatsBetween),
    code: one.code,
    reason:
      one.refusalReason === "seats_not_available"
        ? counted.seatsNotAvailable
        : own.reasons[one.refusalReason ?? "other"],
  };
  const text = counted[outcome].replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
