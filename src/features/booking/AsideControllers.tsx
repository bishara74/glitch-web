"use client";

import { useTranslations } from "next-intl";
import { countOf } from "@/i18n/format";
import { Chip } from "@/ui/Chip";

const choices = [1, 2, 3, 4];

/** Controllers for each PS5 of the booking. */
export function AsideControllers(props: { value: number; onChange: (value: number) => void }) {
  const t = useTranslations("details");
  return (
    <fieldset className="min-w-0">
      <legend className="type-text-strong mb-2.5">{t("controllers")}</legend>
      <div className="grid grid-cols-4 gap-2">
        {choices.map((count) => (
          <Chip key={count} pressed={props.value === count} onClick={() => props.onChange(count)}>
            {countOf(count).digits}
          </Chip>
        ))}
      </div>
    </fieldset>
  );
}
