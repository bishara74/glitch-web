import { type Copy, usageOf } from "./copy";
import { arabicStyles, englishStyles, type TypeStyle } from "./design";
import { Value } from "./Value";

const styleClass: Record<string, string> = {
  "display-ar": "type-display-ar",
  "title-ar": "type-title-ar",
  "ui-ar": "type-ui-ar",
  "small-ar": "type-small-ar",
  "display-en": "type-display-en",
  "title-en": "type-title-en",
  "ui-en": "type-ui-en",
  "small-en": "type-small-en",
};

function Specimen({ style, lang, text }: { style: TypeStyle; lang: "ar" | "en"; text: Copy }) {
  return (
    <li
      dir={lang === "ar" ? "rtl" : "ltr"}
      className="flex flex-col justify-end gap-2 border-t border-line-quiet pt-4 pb-6"
    >
      <p
        lang={lang}
        data-type-style={style.name}
        className={`wrap-anywhere ${styleClass[style.name]}`}
      >
        {style.sample}
      </p>
      <p className="flex flex-wrap items-baseline gap-x-3">
        <Value strong>{`type-${style.name}`}</Value>
        <Value>{style.spec}</Value>
        <span className="type-small text-ink-muted">{usageOf(text, style.name)}</span>
      </p>
    </li>
  );
}

/** Arabic and English side by side, so the two sizes of one role can be compared. */
export function TypeSpecimens({ text }: { text: Copy }) {
  const pairs = arabicStyles.flatMap((arabic, index) => {
    const english = englishStyles[index];
    return english ? [{ arabic, english }] : [];
  });
  return (
    <ul className="grid gap-x-8 lg:grid-cols-2">
      {pairs.map(({ arabic, english }) => [
        <Specimen key={arabic.name} style={arabic} lang="ar" text={text} />,
        <Specimen key={english.name} style={english} lang="en" text={text} />,
      ])}
    </ul>
  );
}
