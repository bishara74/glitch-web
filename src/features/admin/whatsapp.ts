import type { Locale } from "@/i18n/locales";
import { dayOf, formatDate, formatTime } from "@/i18n/format";
import type { Clock } from "@/lib/time";
import type ar from "../../../messages/ar.json";
import type { DecidedRequest } from "./requests";

/** "staffMessage" of both message files: the message is in the customer's language, not the page's. */
export type MessageWords = Record<Locale, (typeof ar)["staffMessage"]>;

const LONGEST_NAME = 40;
/** More than a year or a tag needs: the name has a number to call in it. */
const MOST_DIGITS = 4;

/**
 * A name as it goes into the message: letters and their marks, spaces, apostrophes, hyphens, a few
 * digits, and dots with a space after them, so that nothing in it reads as a link or a
 * number to call. Empty when nothing of it can be shown.
 */
function safeName(name: string): string {
  const hasNumber = (name.match(/\p{Nd}/gu)?.length ?? 0) > MOST_DIGITS;
  const plain = (hasNumber ? name.replace(/\p{Nd}/gu, " ") : name)
    .replace(/[^\p{L}\p{M}\p{Nd}\s.'‘’-]/gu, " ")
    // Dots and hyphens left standing on their own, as between the parts of a number.
    .replace(/(?<![\p{L}\p{M}\p{Nd}])[.-](?![\p{L}\p{M}\p{Nd}])/gu, " ")
    .replaceAll(".", ". ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/[\p{L}\p{Nd}]/u.test(plain)) return "";
  let cut = "";
  // By what reads as one character, so that no letter loses its marks.
  for (const { segment } of new Intl.Segmenter().segment(plain)) {
    if ([...cut, ...segment].length > LONGEST_NAME) break;
    cut += segment;
  }
  return cut.trim();
}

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
    name: safeName(one.customerName),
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
  // Without a name, the space before it goes too.
  const message = values.name ? counted[outcome] : counted[outcome].replace(" {name}", "");
  const text = message.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
