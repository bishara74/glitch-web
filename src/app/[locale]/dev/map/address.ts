import { z } from "zod";
import { sampleStates, sampleToday } from "@/features/map/sampleStates";
import type { Size } from "@/features/map/camera";
import type { StationStates } from "@/features/map/stationState";
import { addDays } from "@/i18n/format";

export type Address = Record<string, string | string[] | undefined>;

const days = [0, 1, 2, 3, 4, 5, 6].map((day): string => addDays(sampleToday, day));

/**
 * The sample data of this page. The filters, the floor and the selection are read in the browser,
 * as on the booking page (src/features/map/address.ts). Anything unreadable counts as not given.
 */
const schema = z.object({
  /** Stations to show as booked or playing besides those of the pictures, by their labels. */
  booked: z.string().catch(""),
  playing: z.string().catch(""),
  /** 2026-11-19, the pictures' first day, to 2026-11-25. */
  day: z.string().catch(""),
  /** Size of the map: 358 x 498 on the design's phone, 680 x 540 on its desktop. */
  w: z.coerce.number().int().min(100).max(2000).catch(358),
  h: z.coerce.number().int().min(100).max(2000).catch(498),
  /** 1: the map alone, without its buttons. */
  bare: z.literal("1").optional().catch(undefined),
});

export function readAddress(address: Address): {
  states: StationStates;
  size: Size;
  isBare: boolean;
} {
  const { booked, playing, day, w, h, bare } = schema.parse(address);
  return {
    states: sampleStates(Math.max(0, days.indexOf(day)), {
      booked: booked.split(","),
      playing: playing.split(","),
    }),
    size: { w, h },
    isBare: bare === "1",
  };
}
