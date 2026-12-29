/*
 * "Remove from this browser" reaches every tab: what each one keeps of the customer is emptied.
 * `localStorage` is what the tabs share; each tab remembers which removal it has already obeyed, so
 * that one that was asleep obeys it when it next looks.
 */
export const draftStorageName = "glitch.details-draft";
export const unansweredStorageName = "glitch.unanswered-booking";
export const forgottenStorageName = "glitch.forgotten-at";
const obeyed = "glitch.forgotten-obeyed";
const toSay = "glitch.forgotten-say";

/* Storage can be switched off or full: each of these then does what it can. */
export function emptyTab(): void {
  try {
    window.sessionStorage.removeItem(draftStorageName);
    window.sessionStorage.removeItem(unansweredStorageName);
  } catch {
    // Nothing to do: see above.
  }
}

const forgottenAt = () => window.localStorage.getItem(forgottenStorageName);

/** Before the tab reads or writes what it keeps. */
export function emptyIfForgotten(): void {
  try {
    const at = forgottenAt();
    if (!at || window.sessionStorage.getItem(obeyed) === at) return;
    emptyTab();
    window.sessionStorage.setItem(obeyed, at);
  } catch {
    // Nothing to do: see above.
  }
}

/** In the tab that removed: it empties itself and tells the others. */
export function markForgotten(): void {
  emptyTab();
  try {
    window.sessionStorage.setItem(toSay, "1");
    window.localStorage.setItem(forgottenStorageName, String(Date.now()));
  } catch {
    // Nothing to do: see above.
  }
  emptyIfForgotten();
}

/** Once: the page that comes next says that it was done. */
export function takeForgottenNotice(): boolean {
  try {
    const is = window.sessionStorage.getItem(toSay) !== null;
    window.sessionStorage.removeItem(toSay);
    return is;
  } catch {
    return false;
  }
}

export function forgottenSince(time: number): boolean {
  try {
    return Number(forgottenAt()) > time;
  } catch {
    return false;
  }
}
