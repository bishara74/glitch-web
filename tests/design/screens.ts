import type { Page } from "@playwright/test";
import type { Locale } from "@/i18n/locales";
import type { Box } from "./compare";

/** What the approved pictures show as now. Dev pages with the sample data use the same day. */
export const designNow = new Date("2026-11-19T15:30:00+02:00");

export interface Screen {
  /** File name in docs/design/screens, with * for the language. It also gives the size. */
  picture: `${"phone" | "desktop"}-*-${string}`;
  /** Address after the language: "/dev/ui" opens /ar/dev/ui and /en/dev/ui. */
  path: `/${string}`;
  /** Clicks that lead to the state. Select by role and name, or by data attributes. */
  steps?: (page: Page, locale: Locale) => Promise<void>;
  /** Compare only this part of the picture, in CSS pixels. Arabic is often mirrored. */
  crop?: Box | Record<Locale, Box>;
  /** With `crop`, when the part sits elsewhere on our page: the element whose corner it starts at. */
  element?: string;
}

/** The floor map alone. On the phone the design's floor and date buttons lie over its foot. */
function map(picture: Screen["picture"], address: string): Screen {
  const isPhone = picture.startsWith("phone");
  const size = isPhone ? { w: 358, h: 498 } : { w: 680, h: 500 };
  return {
    picture,
    path: `/dev/map?w=${size.w}&h=${size.h}&${address}`,
    crop: isPhone
      ? { x: 16, y: 214, ...size }
      : { ar: { x: 672, y: 300, ...size }, en: { x: 88, y: 280, ...size } },
    element: "[data-map]",
  };
}

export const screens: Screen[] = [
  map("phone-*-01-map-whole-center", ""),
  map("phone-*-02-map-ground-floor", "floor=0"),
  map("phone-*-03-map-first-floor", "floor=1"),
  map("phone-*-05-another-day", "day=2026-11-22"),
  map("phone-*-06-pc-regular-lit", "d=pc&t=regular"),
  map("phone-*-07-pc-regular-picked", "d=pc&t=regular&s=01,02"),
  map("phone-*-08-pc-vip-lit", "d=pc&t=vip"),
  map("phone-*-09-pc-vip-picked", "d=pc&t=vip&s=20,21,22"),
  map("phone-*-10-ps5-regular-lit", "d=ps5&t=regular"),
  map("phone-*-11-ps5-regular-picked", "d=ps5&t=regular&s=P1"),
  map("phone-*-12-ps5-vip-lit", "d=ps5&t=vip"),
  map("phone-*-13-ps5-vip-picked", "d=ps5&t=vip&s=P7"),
  map("desktop-*-01-pc-vip-picked", "d=pc&t=vip&s=20,21,22"),
  map("desktop-*-02-pc-regular-picked", "d=pc&t=regular&s=01,02"),
  map("desktop-*-03-ps5-regular-picked", "d=ps5&t=regular&s=P1"),
  map("desktop-*-04-ps5-vip-picked", "d=ps5&t=vip&s=P7"),
  map("desktop-*-05-nothing-picked", "d=ps5&t=vip"),
  map("desktop-*-07-another-day", "d=pc&t=vip&day=2026-11-22"),
];
