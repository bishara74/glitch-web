import type { Locale } from "@/i18n/locales";
import { canvasStyles } from "./canvasStyles";
import { Value } from "./Value";

/** The value as the canvas writes it, without its template marks: "600 17px/24px F.b". */
function plain(source: string): string {
  return source.replace(/\{\{|\}\}/g, "");
}

export function CanvasType({ locale }: { locale: Locale }) {
  const other = locale === "ar" ? "en" : "ar";
  return (
    <ul className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
      {canvasStyles.map(({ className, sources, sample, inOtherLanguage }) => (
        <li key={className} className="flex min-w-0 flex-col justify-end gap-1">
          <p
            lang={inOtherLanguage && other}
            data-type-style={className.replace("type-", "")}
            className={className}
          >
            {sample[locale]}
          </p>
          <p>
            <Value strong>{className}</Value>
          </p>
          {sources.map((source) => (
            <p key={source}>
              <Value>{plain(source)}</Value>
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}
