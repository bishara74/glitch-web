import "server-only";
import type { ZoneId } from "@/features/map/geometry";
import type { ZonePrice } from "@/features/map/snapshot";

/**
 * The owner's sample prices, in shekels (OWNER-DECISIONS Q4 and Racing seat). Only the map's
 * snapshot reads them until there is a table for them.
 */
export const prices: Record<ZoneId, ZonePrice> = {
  "pc-regular": { ils: 8, unit: "person-hour" },
  "pc-vip-1": { ils: 12, unit: "person-hour" },
  "pc-vip-2": { ils: 12, unit: "person-hour" },
  "ps5-regular": { ils: 10, unit: "person-hour" },
  "ps5-vip-1": { ils: 15, unit: "person-hour" },
  "ps5-vip-2": { ils: 15, unit: "person-hour" },
  racing: { ils: 10, unit: "seat-half-hour" },
};
