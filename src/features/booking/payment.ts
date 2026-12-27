import { isStationId } from "@/features/map/geometry";
import type { MapSnapshot } from "@/features/map/snapshot";
import type { CustomerRequest } from "@/server/booking/customer-request";
import { pricesFor, unitsIn } from "./panel";
import type { Payment } from "./RequestSummary";

/** What the counter will ask for, at today's prices; null when the seats differ in price. */
export function paymentFor(
  request: CustomerRequest,
  prices: MapSnapshot["prices"],
): Payment | null {
  const ids = request.stations.map(({ id }) => id).filter(isStationId);
  const [price, another] = pricesFor(prices, ids, { device: request.device, tier: null });
  if (!price || another) return null;
  const minutes = (Date.parse(request.endsAt) - Date.parse(request.startsAt)) / 60_000;
  return { ils: price.ils * unitsIn(minutes, price), perPerson: price.unit === "person-hour" };
}
