import mark from "./logo/glitch-mark.svg";
import wordmarkAr from "./logo/glitch-wordmark-ar.svg";
import wordmarkEn from "./logo/glitch-wordmark-en.svg";
import type { Locale } from "@/i18n/locales";

const wordmarks = { ar: wordmarkAr, en: wordmarkEn };

/**
 * The mark on a phone, 36 × 36 px, and the wordmark of the page's language from `lg` up, 28px
 * high. A <picture> fetches only the one in use, and the sizes keep its place while it loads.
 * In high contrast the page may turn white, so the white letters bring their own ground.
 */
export function Logo({ locale, name }: { locale: Locale; name: string }) {
  const wordmark = wordmarks[locale];
  return (
    <picture className="block forced-colors:bg-night forced-colors:forced-color-adjust-none">
      <source
        media="(width >= 64rem)"
        srcSet={wordmark.src}
        width={wordmark.width}
        height={wordmark.height}
      />
      <img
        src={mark.src}
        width={mark.width}
        height={mark.height}
        alt={name}
        className="block size-9 lg:h-7 lg:w-auto"
      />
    </picture>
  );
}
