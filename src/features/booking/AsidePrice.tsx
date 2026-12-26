"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ZonePrice } from "@/features/map/snapshot";
import { countOf, formatMoney } from "@/i18n/format";
import { unitsIn } from "./panel";
import { useDuration } from "./useDuration";

/** One amount, or the two ends when the picks differ in price. */
function useAmount() {
  const locale = useLocale();
  return (amounts: readonly number[]) => {
    const [low = 0, high = low] = [amounts[0], amounts.at(-1)];
    if (low === high) return formatMoney(low, locale);
    return `${formatMoney(low, locale)} – ${formatMoney(high, locale)}`;
  };
}

/** "₪12 an hour" or "₪10 per 30 min". */
export function useHourly(): (prices: readonly ZonePrice[]) => string {
  const t = useTranslations("price");
  const amount = useAmount();
  return (prices) => {
    const unit = prices[0]?.unit === "seat-half-hour" ? "halfHour" : "hourly";
    return t(unit, { price: amount(prices.map(({ ils }) => ils)) });
  };
}

/**
 * The price of the whole booking: per person, and for the racing seat the seat's. Only shown once
 * something is picked.
 */
export function AsidePrice({ prices, minutes }: { prices: ZonePrice[]; minutes: number }) {
  const t = useTranslations("price");
  const amount = useAmount();
  const hourly = useHourly();
  const duration = useDuration();
  const [first] = prices;
  if (!first) return null;

  const units = unitsIn(minutes, first);
  const total = amount(prices.map((price) => price.ils * unitsIn(minutes, price)));
  const isSeat = first.unit === "seat-half-hour";
  const calculation = !isSeat
    ? t("calculation", { hourly: hourly(prices), duration: duration(minutes) })
    : units > 1
      ? t("calculation", { hourly: hourly(prices), duration: countOf(units).digits })
      : hourly(prices);

  return (
    <div className="lg:pt-3.5 lg:shadow-[0_-1px_0_var(--color-line-quiet)]">
      {/* As wide as its words, so that the panel widens for them as in the design. */}
      <div className="flex w-max max-w-full min-w-full flex-wrap items-end justify-between gap-3">
        <div>
          <p className="type-text-strong">{t("label")}</p>
          <p className="type-helper text-ink-muted lg:type-detail">{calculation}</p>
        </div>
        <p aria-live="polite" className="type-price lg:type-price-lg">
          {isSeat ? total : t("perPerson", { price: total })}
        </p>
      </div>
    </div>
  );
}
