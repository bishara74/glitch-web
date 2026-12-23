"use client";

import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { Suspense, useEffect, useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";

/* Each language is named in itself, so these are not translations. The spoken name starts with the
   visible label, which is what someone using voice control says. */
const targets = {
  ar: { locale: "en", label: "EN", name: "EN, English" },
  en: { locale: "ar", label: "عربي", name: "العربية" },
} as const;

function QueryReader({ onRead }: { onRead: (query: string) => void }) {
  const query = useSearchParams().toString();
  useEffect(() => onRead(query), [query, onRead]);
  return null;
}

/**
 * Opens the same page, query string and #hash included, in the other language, and remembers the
 * choice. A box on a phone, a plain word in the desktop's row of links.
 */
export function LanguageSwitch() {
  const { locale, label, name } = targets[useLocale()];
  const path = usePathname();
  const [query, setQuery] = useState("");
  const [hash, setHash] = useState("");
  // The server never sees the #hash, and the app can change it unannounced: read it before use.
  const readHash = () => setHash(window.location.hash);
  return (
    <>
      <Link
        href={`${path}${query && `?${query}`}${hash}`}
        onPointerDown={readHash}
        onFocus={readHash}
        locale={locale}
        lang={locale}
        aria-label={name}
        className="type-switch edge press grid min-h-11 min-w-11 place-items-center px-2.5 py-3 inset-ring inset-ring-line lg:type-text lg:-mx-2 lg:px-3 lg:py-0 lg:inset-ring-0"
      >
        {label}
      </Link>
      {/* The page is built before there is a query to read. Only the reader waits for it: if the
          link did, it would be swapped out and drop the keyboard's focus. */}
      <Suspense>
        <QueryReader onRead={setQuery} />
      </Suspense>
    </>
  );
}
