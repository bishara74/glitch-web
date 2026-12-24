/** Embedded browsers can refuse Google OAuth. Android webviews may omit the host app's name. */
export function inAppBrowser(userAgent: string): boolean {
  return /Instagram|WhatsApp|FBAN\/|FBAV\/|FB_IAB|FBIOS|FB4A|;\s*wv\)/i.test(userAgent);
}

export function isEmbeddedBrowser(): boolean {
  return inAppBrowser(navigator.userAgent);
}
