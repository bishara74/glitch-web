import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { preload } from "react-dom";
import { firstPaintFonts, fontVariables } from "@/fonts";
import { directionOf, isLocale, locales } from "@/i18n/locales";
import "../globals.css";

export const metadata: Metadata = {
  title: "GLITCH",
  description: "Book your station at GLITCH, Bethlehem.",
};

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  for (const url of firstPaintFonts[locale]) {
    preload(url, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }

  return (
    <html lang={locale} dir={directionOf(locale)} className={fontVariables}>
      <body>{children}</body>
    </html>
  );
}
