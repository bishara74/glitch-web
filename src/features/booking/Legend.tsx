import { useTranslations } from "next-intl";

const keys = [
  { name: "free", swatch: "inset-ring-[1.5px] inset-ring-line" },
  {
    name: "booked",
    swatch:
      "bg-[repeating-linear-gradient(135deg,var(--color-hatch)_0_2px,transparent_2px_5px)] inset-ring inset-ring-hatch",
  },
  { name: "playing", swatch: "bg-hatch" },
  { name: "picked", swatch: "bg-amber" },
] as const;

/** What the colours of the seats mean. Under the booking bar on a phone, under the map on a desktop. */
export function Legend({ className = "" }: { className?: string }) {
  const t = useTranslations("map");
  return (
    <ul
      aria-label={t("key")}
      className={`type-legend flex flex-wrap gap-x-3.5 gap-y-1 text-ink-muted lg:type-detail lg:gap-x-7 lg:gap-y-2 ${className}`}
    >
      {keys.map(({ name, swatch }) => (
        <li key={name} className="flex items-center gap-1.5 lg:gap-2">
          <span aria-hidden="true" className={`edge size-3.5 flex-none lg:size-4 ${swatch}`} />
          {t(name)}
        </li>
      ))}
    </ul>
  );
}
