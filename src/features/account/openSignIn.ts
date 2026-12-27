/** Asks the header's sign-in sheet to open, from elsewhere on a page. */
export const openSignInEvent = "glitch:open-sign-in";

/** `from` gets the focus back when the sheet closes. */
export function openSignIn(from: HTMLElement): void {
  document.dispatchEvent(new CustomEvent(openSignInEvent, { detail: from }));
}
