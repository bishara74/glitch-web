import localFont from "next/font/local";
import chakraBold from "./chakra-petch/ChakraPetchBold.woff2";
import chakraBoldItalic from "./chakra-petch/ChakraPetchBoldItalic.woff2";
import chakraSemiBold from "./chakra-petch/ChakraPetchSemiBold.woff2";
import chakraMedium from "./chakra-petch/ChakraPetchMedium.woff2";
import plexMedium from "./ibm-plex-sans-arabic/IBMPlexSansArabicMedium.woff2";
import kufiBold from "./noto-kufi-arabic/NotoKufiArabicBold.woff2";

/*
 * `preload: false`, because next/font would preload every weight in both languages; the layout
 * preloads firstPaintFonts instead. `adjustFontFallback: false`, because the Arial stand-in
 * would catch Arabic letters and ₪ before the second typeface of the stack gets a turn.
 */
export const chakraPetch = localFont({
  src: [
    { path: "./chakra-petch/ChakraPetchMedium.woff2", weight: "500", style: "normal" },
    { path: "./chakra-petch/ChakraPetchSemiBold.woff2", weight: "600", style: "normal" },
    { path: "./chakra-petch/ChakraPetchBold.woff2", weight: "700", style: "normal" },
    { path: "./chakra-petch/ChakraPetchBoldItalic.woff2", weight: "700", style: "italic" },
  ],
  variable: "--font-chakra-petch",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

export const notoKufiArabic = localFont({
  src: "./noto-kufi-arabic/NotoKufiArabicBold.woff2",
  weight: "700",
  variable: "--font-noto-kufi-arabic",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

export const ibmPlexSansArabic = localFont({
  src: [
    { path: "./ibm-plex-sans-arabic/IBMPlexSansArabicRegular.woff2", weight: "400" },
    { path: "./ibm-plex-sans-arabic/IBMPlexSansArabicMedium.woff2", weight: "500" },
    { path: "./ibm-plex-sans-arabic/IBMPlexSansArabicSemiBold.woff2", weight: "600" },
  ],
  variable: "--font-ibm-plex-sans-arabic",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

/** Goes on <html>: gives tokens.css the three families. */
export const fontVariables = [chakraPetch, notoKufiArabic, ibmPlexSansArabic]
  .map((font) => font.variable)
  .join(" ");

/**
 * The files each language needs for its first paint (build plan, section 9, plus the English body weight). These addresses match
 * the ones next/font writes only while the file names hold no hyphen; the e2e test guards that no
 * font is fetched twice.
 */
export const firstPaintFonts = {
  ar: [kufiBold, plexMedium, chakraBold],
  en: [chakraMedium, chakraSemiBold, chakraBoldItalic],
};
