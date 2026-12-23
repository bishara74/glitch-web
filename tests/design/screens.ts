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

export const screens: Screen[] = [
  // The site header.
  { picture: "phone-*-01-map-whole-center", path: "/", crop: { x: 0, y: 0, w: 390, h: 60 } },
  { picture: "desktop-*-01-pc-vip-picked", path: "/", crop: { x: 0, y: 0, w: 1440, h: 80 } },
  {
    picture: "phone-*-08-pc-vip-lit",
    path: "/dev/ui",
    steps: (page) => page.locator('[data-piece="segmented"]').getByText("VIP").click(),
    crop: { x: 16, y: 162, w: 358, h: 52 },
    element: '[data-piece="segmented"] > div',
  },
];
