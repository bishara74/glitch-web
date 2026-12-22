import type { Locale } from "@/i18n/locales";

/** Sizes the approved screens use beyond tokens.json. tokens.test.ts ties them to both. */
export interface CanvasStyle {
  name: string;
  className: string;
  /** Size and line height as the canvas writes them. */
  size: string;
  /** Only where English has its own line height. */
  sizeEn?: string;
  sample: Record<Locale, string>;
}

export const canvasStyles: CanvasStyle[] = [
  {
    name: "hero",
    className: "type-hero",
    size: "40px/1.5",
    sizeEn: "40px/1",
    sample: { ar: "اختار محطتك", en: "Pick your station." },
  },
  {
    name: "headline",
    className: "type-headline",
    size: "28px/44px",
    sample: { ar: "آخر خطوة", en: "One last step." },
  },
  {
    name: "sheet-title",
    className: "type-sheet-title",
    size: "22px/34px",
    sample: { ar: "تفاصيل الحجز", en: "Booking details" },
  },
  {
    name: "subheading",
    className: "type-subheading",
    size: "18px/30px",
    sample: { ar: "حسابك على أجهزة GLITCH", en: "Your GLITCH PC login" },
  },
  {
    name: "lead",
    className: "type-lead",
    size: "17px/28px",
    sample: { ar: "الخميس 19 تشرين الثاني، 20:00", en: "Thursday 19 November, 20:00" },
  },
  {
    name: "action",
    className: "type-action",
    size: "17px/24px",
    sample: { ar: "أكّد الحجز", en: "Confirm booking" },
  },
  {
    name: "body",
    className: "type-body",
    size: "15px/24px",
    sample: {
      ar: "إذا تأخرت أكثر من 15 دقيقة، الحجز بيتلغى لحاله.",
      en: "If you're more than 15 minutes late, the booking cancels itself.",
    },
  },
  {
    name: "note",
    className: "type-note",
    size: "14px/22px",
    sample: { ar: "الدفع عند الكاونتر.", en: "Pay at the counter." },
  },
  {
    name: "legend",
    className: "type-legend",
    size: "12px/18px",
    sample: { ar: "عم يلعب حدا", en: "Someone's playing" },
  },
  {
    name: "zone",
    className: "type-zone",
    size: "12px/16px",
    sample: { ar: "غرفة VIP 1", en: "VIP room 1" },
  },
  {
    name: "price",
    className: "type-price",
    size: "24px/32px",
    sample: { ar: "24 ₪ عالواحد", en: "₪24 per person" },
  },
  {
    name: "price-lg",
    className: "type-price-lg",
    size: "26px/32px",
    sample: { ar: "24 ₪ عالواحد", en: "₪24 per person" },
  },
  {
    name: "number-chip",
    className: "type-number-chip",
    size: "18px/1",
    sample: { ar: "07", en: "07" },
  },
  {
    name: "number-chip-lg",
    className: "type-number-chip-lg",
    size: "20px/1",
    sample: { ar: "07", en: "07" },
  },
  {
    name: "number-map",
    className: "type-number-map",
    size: "13px/16px",
    sample: { ar: "07", en: "07" },
  },
];
