import type { Locale } from "@/i18n/locales";

/**
 * Every `font:` value of the approved screens and the style that carries it. tokens.test.ts fails
 * when a value has no style, or two values that look different share one.
 */
export interface CanvasStyle {
  /** Written out in full, so Tailwind finds it. */
  className: string;
  /**
   * As the canvas writes it. F.h is the headline typeface, F.b the text typeface, F.sw the one of
   * the language on the switch. All three follow the language; the others stay as written.
   */
  sources: [string, ...string[]];
  sample: Record<Locale, string>;
  /** The words are in the other language, as on the language switch. */
  inOtherLanguage?: true;
}

const same = (text: string) => ({ ar: text, en: text });
const day = { ar: "الخميس 19 تشرين الثاني", en: "Thursday 19 November" };
const price = { ar: "24 ₪ عالواحد", en: "₪24 per person" };

export const canvasStyles: CanvasStyle[] = [
  {
    className: "type-hero",
    sources: ["{{F.hs}} 700 40px/{{F.hl}} {{F.h}}"],
    sample: { ar: "اختار محطتك", en: "Pick your station." },
  },
  {
    className: "type-confirmation",
    sources: ["{{F.hs}} 700 34px/52px {{F.h}}"],
    sample: { ar: "انحجزت", en: "You're booked." },
  },
  {
    className: "type-headline",
    sources: ["{{F.hs}} 700 28px/44px {{F.h}}"],
    sample: { ar: "آخر خطوة", en: "One last step." },
  },
  {
    className: "type-sheet-title",
    sources: ["{{F.hs}} 700 22px/34px {{F.h}}"],
    sample: { ar: "تفاصيل الحجز", en: "Booking details" },
  },
  {
    className: "type-subheading",
    sources: ["{{F.hs}} 700 18px/30px {{F.h}}"],
    sample: { ar: "حسابك على أجهزة GLITCH", en: "Your GLITCH PC login" },
  },
  {
    className: "type-panel-title",
    sources: ["700 22px/28px {{F.b}}"],
    sample: { ar: "حجزك", en: "Your booking" },
  },
  {
    className: "type-lead",
    sources: ["500 17px/28px {{F.b}}"],
    sample: { ar: "الخميس 19 تشرين الثاني، 20:00", en: "Thursday 19 November, 20:00" },
  },
  {
    className: "type-text",
    sources: ["500 16px/24px {{F.b}}", "500 16px/24px {{F.sw}}"],
    sample: { ar: "المكافآت", en: "Rewards" },
  },
  {
    className: "type-text-strong",
    sources: ["600 16px/24px {{F.b}}"],
    sample: { ar: "بتبلّش الساعة", en: "Starts at" },
  },
  {
    className: "type-body",
    sources: ["400 15px/24px {{F.b}}"],
    sample: {
      ar: "إذا تأخرت أكثر من 15 دقيقة، الحجز بيتلغى لحاله.",
      en: "If you're more than 15 minutes late, the booking cancels itself.",
    },
  },
  {
    className: "type-empty",
    sources: ["500 15px/22px {{F.b}}"],
    sample: { ar: "لسا ما اخترت محطات.", en: "No stations yet." },
  },
  { className: "type-date-line", sources: ["600 15px/22px {{F.b}}"], sample: day },
  {
    className: "type-note",
    sources: ["400 14px/22px {{F.b}}"],
    sample: { ar: "الدفع عند الكاونتر لما توصل.", en: "Pay at the counter when you arrive." },
  },
  {
    className: "type-note-strong",
    sources: ["500 14px/22px {{F.b}}"],
    sample: { ar: "غرفة VIP 1، الطابق الأرضي", en: "VIP room 1, ground floor" },
  },
  {
    className: "type-detail",
    sources: ["500 14px/20px {{F.b}}"],
    sample: { ar: "من 20:00 لـ 22:00", en: "20:00 to 22:00" },
  },
  {
    className: "type-helper",
    sources: ["400 13px/20px {{F.b}}"],
    sample: { ar: "6 أحرف أو أكثر", en: "6 characters or more" },
  },
  {
    className: "type-error",
    sources: ["500 13px/20px {{F.b}}"],
    sample: { ar: "اكتب اسمك.", en: "Enter your name." },
  },
  {
    className: "type-picks",
    sources: ["500 13px/20px 'Chakra Petch', {{F.b}}"],
    sample: { ar: "20، 21، 22 · 12 ₪ بالساعة", en: "20, 21, 22 · ₪12 an hour" },
  },
  {
    className: "type-legend",
    sources: ["500 12px/18px {{F.b}}"],
    sample: { ar: "عم يلعب حدا", en: "Someone's playing" },
  },
  { className: "type-price", sources: ["700 24px/32px {{F.b}}"], sample: price },
  { className: "type-price-lg", sources: ["700 26px/32px {{F.b}}"], sample: price },
  {
    className: "type-action",
    sources: ["600 17px/24px {{F.b}}"],
    sample: { ar: "أكّد الحجز", en: "Confirm booking" },
  },
  {
    className: "type-action-lg",
    sources: ["600 18px/24px {{F.b}}"],
    sample: { ar: "احجز 3 محطات", en: "Book 3 stations" },
  },
  {
    className: "type-choice",
    sources: ["600 16px/1 'Chakra Petch', 'IBM Plex Sans Arabic', sans-serif"],
    sample: { ar: "عادي 20:00", en: "Regular 20:00" },
  },
  {
    className: "type-choice-lg",
    sources: ["600 16px/1 {{F.b}}"],
    sample: { ar: "عادي 20:00", en: "Regular 20:00" },
  },
  {
    className: "type-step",
    sources: ["600 22px/1 'Chakra Petch', sans-serif"],
    sample: same("− +"),
  },
  { className: "type-step-lg", sources: ["600 22px/1 {{F.b}}"], sample: same("− +") },
  {
    className: "type-option",
    sources: ["600 15px/20px {{F.b}}"],
    sample: { ar: "كود على واتساب", en: "WhatsApp code" },
  },
  {
    className: "type-option-lg",
    sources: ["600 16px/22px {{F.b}}"],
    sample: { ar: "بكرا", en: "Tomorrow" },
  },
  {
    className: "type-provider",
    sources: ["600 15px/20px 'Chakra Petch', sans-serif"],
    sample: same("Google"),
  },
  {
    className: "type-switch",
    sources: ["600 15px/1 {{F.sw}}"],
    sample: { ar: "EN", en: "عربي" },
    inOtherLanguage: true,
  },
  {
    className: "type-day",
    sources: ["600 14px/18px {{F.b}}"],
    sample: { ar: "اليوم", en: "Today" },
  },
  {
    className: "type-tab",
    sources: ["500 13px/18px {{F.b}}"],
    sample: { ar: "المركز كلّه", en: "Whole center" },
  },
  {
    className: "type-link",
    sources: ["500 15px/1 {{F.b}}"],
    sample: { ar: "غيّر المحطات", en: "Change stations" },
  },
  {
    className: "type-link-sm",
    sources: ["500 14px/1 {{F.b}}"],
    sample: { ar: "غيّر اليوم", en: "Change day" },
  },
  {
    className: "type-label",
    sources: ["600 14px/20px {{F.b}}"],
    sample: { ar: "الاسم الكامل", en: "Full name" },
  },
  {
    className: "type-input",
    sources: ["500 16px/24px 'IBM Plex Sans Arabic','Chakra Petch',sans-serif"],
    sample: { ar: "رامي خوري", en: "Rami Khoury" },
  },
  {
    className: "type-floor",
    sources: ["500 13px/20px 'IBM Plex Sans Arabic', 'Chakra Petch', sans-serif"],
    sample: { ar: "الطابق الأرضي", en: "Ground floor" },
  },
  {
    className: "type-zone",
    sources: ["600 12px/16px 'Chakra Petch', 'IBM Plex Sans Arabic', sans-serif"],
    sample: { ar: "PC عادي", en: "VIP 1" },
  },
  {
    className: "type-status",
    sources: ["600 12px/16px 'IBM Plex Sans Arabic', 'Chakra Petch', sans-serif"],
    sample: { ar: "عم يلعب حدا · بتفضى 21:00", en: "Playing · free at 21:00" },
  },
  {
    className: "type-number-map",
    sources: ["700 13px/16px 'Chakra Petch', sans-serif"],
    sample: same("07"),
  },
  {
    className: "type-number-map-lg",
    sources: ["700 14px/16px 'Chakra Petch', sans-serif"],
    sample: same("P6"),
  },
  {
    className: "type-number-chip",
    sources: ["700 18px/1 'Chakra Petch', sans-serif"],
    sample: same("20"),
  },
  { className: "type-number-chip-lg", sources: ["700 20px/1 {{F.b}}"], sample: same("20") },
  {
    className: "type-number-tile",
    sources: ["italic 700 40px/1 'Chakra Petch', sans-serif"],
    sample: same("20"),
  },
];
