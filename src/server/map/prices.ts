import "server-only";
import type { ZoneId } from "@/features/map/geometry";

/**
 * The owner's sample prices, in shekels per person per hour (OWNER-DECISIONS Q4). They live here
 * until there is a table for them. Only the map's snapshot reads them.
 */
export const hourlyIls: Record<ZoneId, number> = {
  "pc-regular": 8,
  "pc-vip-1": 12,
  "pc-vip-2": 12,
  "ps5-regular": 10,
  "ps5-vip-1": 15,
  "ps5-vip-2": 15,
};
