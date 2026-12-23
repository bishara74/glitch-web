type Place = HTMLElement | null;

interface Closed {
  opener: Element | null;
  /** Read late: the screen may still be putting it in place. */
  fallback: () => Place;
}

let closed: Closed[] = [];

/**
 * Gives focus back once every layer that closes in the same update has closed. Until then the
 * button that opened the first one may still lie under another layer, where it takes no focus.
 */
export function returnFocus(opener: Element | null, fallback: () => Place): void {
  closed.push({ opener, fallback });
  if (closed.length === 1) queueMicrotask(giveBack);
}

function giveBack(): void {
  // Openers first, the last one opened in front; then the places named for when they are gone.
  const layers = closed.toReversed();
  closed = [];
  const places = [
    ...layers.map(({ opener }) => opener),
    ...layers.map(({ fallback }) => fallback()),
  ];
  for (const place of places) {
    if (!(place instanceof HTMLElement) || !place.isConnected || place === document.body) continue;
    place.focus();
    if (document.activeElement === place) return;
  }
}
