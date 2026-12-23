"use client";

import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useRef,
} from "react";

const FOCUSABLE =
  "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

interface Modal {
  ref: RefObject<HTMLDialogElement | null>;
  onCancel: (event: SyntheticEvent<HTMLDialogElement>) => void;
  onClose: (event: SyntheticEvent<HTMLDialogElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDialogElement>) => void;
  onClick: (event: MouseEvent<HTMLDialogElement>) => void;
}

/**
 * A native <dialog>: the browser makes the page behind it inert, puts it on top and gives focus
 * back. This adds what it leaves out: `open` as a prop, Tab going round inside instead of out to
 * the browser's bars, and a press beside it as a way out.
 */
export function useModal(open: boolean, close: () => void): Modal {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      // The browser does this too, except when the dialog has just left the page.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);

  return {
    ref,
    onCancel(event) {
      // Escape and Android's back. `open` decides; the effect above then closes it.
      if (event.target !== ref.current) return;
      event.preventDefault();
      close();
    },
    onClose(event) {
      // Browsers may close it without asking, on a second Escape for example. The event comes late:
      // by then it can be open again.
      if (event.target === ref.current && open && !ref.current?.open) close();
    },
    onKeyDown(event) {
      if (event.key === "Tab" && ref.current) keepInside(event, ref.current);
    },
    onClick(event) {
      // Only the backdrop reports the dialog itself: the content covers all of its box.
      if (event.target === ref.current) close();
    },
  };
}

function keepInside(event: KeyboardEvent, dialog: HTMLDialogElement): void {
  const stops = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => element.checkVisibility() && isTabStop(element),
  );
  const first = stops[0];
  const last = stops.at(-1);
  const now = document.activeElement;
  if (!first || !last) return event.preventDefault();
  if (event.shiftKey && (now === first || now === dialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && now === last) {
    event.preventDefault();
    first.focus();
  }
}

/** Tab stops once in a group of radio buttons: at the chosen one, or else at either end. */
function isTabStop(element: HTMLElement): boolean {
  if (!(element instanceof HTMLInputElement) || element.type !== "radio" || !element.name) {
    return true;
  }
  if (element.checked || element === document.activeElement) return true;
  const group = element
    .closest("dialog")
    ?.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(element.name)}"]`);
  return ![...(group ?? [])].some((radio) => radio.checked || radio === document.activeElement);
}
