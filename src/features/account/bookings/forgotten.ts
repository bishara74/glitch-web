/* What the tab remembers after "Remove from this browser", across the page loading anew. */
const at = "glitch.forgotten-at";
const toSay = "glitch.forgotten-say";

/* Storage can be switched off: the page then loads anew without saying so. */
export function markForgotten(): void {
  try {
    window.sessionStorage.setItem(at, String(Date.now()));
    window.sessionStorage.setItem(toSay, "1");
  } catch {
    // Nothing to do: see above.
  }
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
    return Number(window.sessionStorage.getItem(at)) > time;
  } catch {
    return false;
  }
}
