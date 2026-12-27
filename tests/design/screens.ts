import type { Page } from "@playwright/test";
import type { Locale } from "@/i18n/locales";
import type { Box } from "./compare";

/** What the approved pictures show as now. Dev pages with the sample data use the same day. */
export const designNow = new Date("2026-11-19T15:30:00+02:00");

export interface Screen {
  /**
   * File name in docs/design/screens, with * for the language. It also gives the size. The two
   * large pictures of the map are in docs/design/map, in English only.
   */
  picture: `${"phone" | "desktop"}-*-${string}` | "ground-floor" | "first-floor";
  /** Names this part of the picture when another entry compares a different part of it. */
  part?: string;
  /** Address after the language: "/dev/ui" opens /ar/dev/ui and /en/dev/ui. */
  path: `/${string}`;
  /** Clicks that lead to the state. Select by role and name, or by data attributes. */
  steps?: (page: Page, locale: Locale) => Promise<void>;
  /** Compare only this part of the picture, in CSS pixels. Arabic is often mirrored. */
  crop?: Box | Record<Locale, Box>;
  /** With `crop`, when the part sits elsewhere on our page: the element whose corner it starts at. */
  element?: string;
}

/** The floor map. On the phone the floor buttons lie over its foot, and in the design a date button. */
function map(picture: Screen["picture"], address: string): Screen {
  const isPhone = picture.startsWith("phone");
  const size = isPhone ? { w: 358, h: 498 } : { w: 680, h: 540 };
  return {
    picture,
    path: `/dev/map?w=${size.w}&h=${size.h}&${address}`,
    crop: isPhone
      ? { x: 16, y: 214, ...size }
      : { ar: { x: 672, y: 300, ...size }, en: { x: 88, y: 280, ...size } },
    element: "[data-map]",
  };
}

/** One plate, large, with nothing chosen. Its picture starts 6px lower than our map. */
function floor(picture: "ground-floor" | "first-floor", number: 0 | 1): Screen {
  return {
    picture,
    path: `/dev/map?w=459&h=940&bare=1&floor=${number}`,
    crop: { x: 6, y: 29, w: 447, h: 849 },
    element: `[data-map] .map-plate >> nth=${number}`,
  };
}

/** The filter bar of a phone: all three devices and both zone types. */
function phoneFilters(picture: Screen["picture"], address: string): Screen {
  return {
    picture,
    part: "filters",
    path: `/dev/map?${address}`,
    crop: { x: 16, y: 162, w: 358, h: 52 },
    element: "[data-filters]",
  };
}

/** The desktop's filter bar, without the day button that follows it. */
function desktopFilters(picture: Screen["picture"], address: string): Screen {
  return {
    picture,
    part: "filters",
    path: `/dev/map?w=680&h=540&${address}`,
    crop: { ar: { x: 912, y: 216, w: 456, h: 52 }, en: { x: 72, y: 196, w: 462, h: 52 } },
    element: "[data-filters]",
  };
}

function floorButtons(picture: Screen["picture"], address: string): Screen {
  return {
    picture,
    part: "floors",
    path: `/dev/map?${address}`,
    crop: { ar: { x: 204, y: 660, w: 170, h: 44 }, en: { x: 16, y: 660, w: 228, h: 44 } },
    element: "[data-floors]",
  };
}

/** The whole booking screen of a phone, on the dev page with the pictures' data and clock. */
function phoneScreen(picture: Screen["picture"], address: string, steps?: Screen["steps"]): Screen {
  return { picture, part: "screen", path: `/dev/book?${address}`, steps };
}

/** The booking sheet, opened with Continue and, for some pictures, scrolled to its end. */
function phoneSheet(picture: Screen["picture"], address: string, isScrolled = false): Screen {
  return {
    picture,
    part: "screen",
    path: `/dev/book?desk=${address.includes("d=race") ? "race" : "1"}&${address}`,
    steps: async (page) => {
      await page.locator("[data-book-bar] button").last().click();
      await page.locator("dialog[open] .sheet-body").evaluate((body, toEnd) => {
        body.scrollTop = toEnd ? body.scrollHeight : 0;
      }, isScrolled);
    },
  };
}

/** "One last step": as it opens, scrolled to its end, and after Confirm with nothing typed. */
function details(picture: Screen["picture"], steps?: Screen["steps"]): Screen {
  return { picture, part: "screen", path: "/dev/book/signup", steps };
}

async function openDays(page: Page) {
  await page.locator("[data-day-button]:visible").click();
}

/** The whole booking screen of a desktop, with the start and the length its panel shows. */
function desktopScreen(
  picture: Screen["picture"],
  address: string,
  steps?: Screen["steps"],
): Screen {
  const desk = address.includes("d=race") ? "race" : "1";
  const len = desk === "race" ? 30 : 120;
  return {
    picture,
    part: "screen",
    path: `/dev/book?desk=${desk}&${address}&at=20:00&len=${len}`,
    steps,
  };
}

export const screens: Screen[] = [
  phoneScreen("phone-*-01-map-whole-center", ""),
  phoneScreen("phone-*-02-map-ground-floor", "floor=0"),
  phoneScreen("phone-*-03-map-first-floor", "floor=1"),
  phoneScreen("phone-*-04-day-list-open", "", openDays),
  phoneScreen("phone-*-05-another-day", "day=2026-11-22"),
  phoneScreen("phone-*-06-pc-regular-lit", "d=pc&t=regular"),
  phoneScreen("phone-*-07-pc-regular-picked", "d=pc&t=regular&s=01,02"),
  phoneScreen("phone-*-08-pc-vip-lit", "d=pc&t=vip"),
  phoneScreen("phone-*-09-pc-vip-picked", "d=pc&t=vip&s=20,21,22"),
  phoneScreen("phone-*-10-ps5-regular-lit", "d=ps5&t=regular"),
  phoneScreen("phone-*-11-ps5-regular-picked", "d=ps5&t=regular&s=P1"),
  phoneScreen("phone-*-12-ps5-vip-lit", "d=ps5&t=vip"),
  phoneScreen("phone-*-13-ps5-vip-picked", "d=ps5&t=vip&s=P7"),
  phoneScreen("phone-*-21-racing-lit", "d=race"),
  phoneScreen("phone-*-22-racing-picked", "d=race&s=R1"),
  phoneSheet("phone-*-14-booking-sheet", "d=pc&t=vip&s=20,21,22&at=20:00&len=120"),
  phoneSheet("phone-*-15-booking-sheet-scrolled", "d=pc&t=vip&s=20,21,22&at=20:00&len=120", true),
  phoneSheet("phone-*-16-booking-sheet-ps5", "d=ps5&t=regular&s=P1&at=20:00&len=120", true),
  phoneSheet("phone-*-23-booking-sheet-racing", "d=race&s=R1&at=20:00&len=30"),
  phoneSheet("phone-*-24-booking-sheet-racing-90-minutes", "d=race&s=R1&at=20:00&len=90", true),
  details("phone-*-17-your-details"),
  details("phone-*-18-your-details-scrolled", async (page) => {
    await page.locator(".details-panel > div.overflow-y-auto").evaluate((body) => {
      body.scrollTop = body.scrollHeight;
    });
  }),
  details("phone-*-19-your-details-errors", async (page) => {
    await page.locator(".details-panel footer button").click();
  }),
  desktopScreen("desktop-*-01-pc-vip-picked", "d=pc&t=vip&s=20,21,22"),
  desktopScreen("desktop-*-02-pc-regular-picked", "d=pc&t=regular&s=01,02"),
  desktopScreen("desktop-*-03-ps5-regular-picked", "d=ps5&t=regular&s=P1"),
  desktopScreen("desktop-*-04-ps5-vip-picked", "d=ps5&t=vip&s=P7"),
  desktopScreen("desktop-*-05-nothing-picked", "d=ps5&t=vip"),
  desktopScreen("desktop-*-06-day-list-open", "d=pc&t=vip&s=20,21,22", openDays),
  desktopScreen("desktop-*-07-another-day", "d=pc&t=vip&day=2026-11-22"),
  desktopScreen("desktop-*-08-racing-picked", "d=race&s=R1"),
  desktopScreen("desktop-*-09-racing-nothing-picked", "d=race"),
  floor("ground-floor", 0),
  floor("first-floor", 1),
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
  map("phone-*-21-racing-lit", "d=race"),
  map("phone-*-22-racing-picked", "d=race&s=R1"),
  map("desktop-*-01-pc-vip-picked", "d=pc&t=vip&s=20,21,22"),
  map("desktop-*-02-pc-regular-picked", "d=pc&t=regular&s=01,02"),
  map("desktop-*-03-ps5-regular-picked", "d=ps5&t=regular&s=P1"),
  map("desktop-*-04-ps5-vip-picked", "d=ps5&t=vip&s=P7"),
  map("desktop-*-05-nothing-picked", "d=ps5&t=vip"),
  map("desktop-*-07-another-day", "d=pc&t=vip&day=2026-11-22"),
  map("desktop-*-08-racing-picked", "d=race&s=R1"),
  map("desktop-*-09-racing-nothing-picked", "d=race"),
  // The site header.
  {
    picture: "phone-*-01-map-whole-center",
    part: "header",
    path: "/dev/book",
    crop: { x: 0, y: 0, w: 390, h: 60 },
  },
  {
    picture: "desktop-*-01-pc-vip-picked",
    part: "header",
    path: "/dev/book",
    crop: { x: 0, y: 0, w: 1440, h: 80 },
  },
  phoneFilters("phone-*-01-map-whole-center", ""),
  phoneFilters("phone-*-07-pc-regular-picked", "d=pc&t=regular&s=01,02"),
  phoneFilters("phone-*-21-racing-lit", "d=race"),
  desktopFilters("desktop-*-05-nothing-picked", "d=ps5&t=vip"),
  desktopFilters("desktop-*-08-racing-picked", "d=race&s=R1"),
  floorButtons("phone-*-01-map-whole-center", ""),
  floorButtons("phone-*-02-map-ground-floor", "floor=0"),
  floorButtons("phone-*-03-map-first-floor", "floor=1"),
];
