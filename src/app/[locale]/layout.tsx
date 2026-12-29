import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { preload } from "react-dom";
import { ForgottenWatch } from "@/features/booking/ForgottenWatch";
import { firstPaintFonts, fontVariables } from "@/fonts";
import { directionOf, locales } from "@/i18n/locales";
import { night } from "@/styles/night";
import "../globals.css";

export const viewport: Viewport = {
  themeColor: night,
  // The page reaches under the phone's rounded corners; PageFrame and Sheet keep their text out.
  viewportFit: "cover",
  // Android shrinks the page for the keyboard, so what sits at the bottom stays in view.
  interactiveWidget: "resizes-content",
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return { title: t("title"), description: t("description") };
}

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children }: { children: ReactNode }) {
  // An address in another language ends here: src/i18n/request.ts answers it with the 404.
  const locale = await getLocale();

  for (const url of firstPaintFonts[locale]) {
    preload(url, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }

  return (
    <html lang={locale} dir={directionOf(locale)} className={fontVariables}>
      <body>
        <ForgottenWatch />
        {/* Client Components get their text as props; none of the message file is sent along. */}
        <NextIntlClientProvider messages={null}>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
