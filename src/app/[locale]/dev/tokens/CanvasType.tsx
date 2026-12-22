import type { Locale } from "@/i18n/locales";
import { canvasStyles } from "./canvasStyles";
import { Value } from "./Value";

export function CanvasType({ locale }: { locale: Locale }) {
  return (
    <ul className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
      {canvasStyles.map((style) => (
        <li key={style.name} className="flex flex-col justify-end gap-1">
          <p data-type-style={style.name} className={style.className}>
            {style.sample[locale]}
          </p>
          <p className="flex flex-wrap items-baseline gap-x-3">
            <Value strong>{style.className}</Value>
            <Value>{(locale === "en" && style.sizeEn) || style.size}</Value>
          </p>
        </li>
      ))}
    </ul>
  );
}
