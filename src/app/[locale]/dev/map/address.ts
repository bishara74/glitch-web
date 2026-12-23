import { z } from "zod";
import type { FloorMapProps } from "@/features/map/FloorMap";
import { stationByLabel } from "@/features/map/geometry";
import { sampleStates, sampleToday } from "@/features/map/sampleStates";
import { addDays } from "@/i18n/format";

export type Address = Record<string, string | string[] | undefined>;

const days = [0, 1, 2, 3, 4, 5, 6].map((day): string => addDays(sampleToday, day));

/** The first five are named as on the booking page. Anything unreadable counts as not given. */
const schema = z.object({
  /** Device: pc, ps5 or race. */
  d: z.enum(["pc", "ps5", "race"]).nullable().catch(null),
  /** Tier: regular or vip. */
  t: z.enum(["regular", "vip"]).nullable().catch(null),
  /** Picked stations by their labels: 20,21 or P1. */
  s: z.string().catch(""),
  /** Stations to show as booked or playing besides those of the pictures, by their labels. */
  booked: z.string().catch(""),
  playing: z.string().catch(""),
  /** 2026-11-19, the pictures' first day, to 2026-11-25. */
  day: z.string().catch(""),
  /** 0 or 1: that floor alone, unless a filter is on. */
  floor: z.enum(["0", "1"]).nullable().catch(null),
  /** Size of the map: 358 x 498 on the design's phone, 680 x 540 on its desktop. */
  w: z.coerce.number().int().min(100).max(2000).catch(358),
  h: z.coerce.number().int().min(100).max(2000).catch(498),
});

export function readAddress(address: Address): FloorMapProps & { onCard: boolean } {
  const { d, t, s, booked, playing, day, floor, w, h } = schema.parse(address);
  // As on the approved screens: the phone moves to the lit zones, the desktop stays, on a card.
  const isDesktop = w >= 600;
  const isFiltered = d !== null || t !== null;
  const oneFloor = floor === null ? "center" : floor === "0" ? 0 : 1;
  return {
    states: sampleStates(Math.max(0, days.indexOf(day)), {
      booked: booked.split(","),
      playing: playing.split(","),
    }),
    picked: s.split(",").flatMap((label) => stationByLabel(label)?.id ?? []),
    filter: { device: d, tier: t },
    view: isDesktop ? "center" : isFiltered ? "lit" : oneFloor,
    size: { w, h },
    onCard: isDesktop,
  };
}
