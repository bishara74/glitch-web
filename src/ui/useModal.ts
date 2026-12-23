"use client";

import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useRef,
} from "react";
import { returnFocus } from "./returnFocus";

const FOCUSABLE =
  "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

interface Modal {
  ref: RefObject<HTMLDialogElement | null>;
  onCancel: (event: SyntheticEvent<HTMLDialogElement>) => void;
  onClose: (event: SyntheticEvent<HTMLDialogElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDialogElement>) => void;
  onPointerDown: (event: PointerEvent<HTMLDialogElement>) => void;
  onClick: (event: MouseEvent<HTMLDialogElement>) => void;
}

/**
 * A native <dialog>: the browser makes the page behind it inert, puts it on top. This
 * adds what it leaves out: `open` as a prop, Tab going round inside instead of out to the
 * browser's bars, a press beside it as a way out, and focus that finds its way back when several
 * layers close at once or the button that opened it is gone (`returnTo`).
 */
export function useModal(
  open: boolean,
  close: () => void,
  returnTo?: RefObject<HTMLElement | null>,
): Modal {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedBeside = useRef(false);
  const fallback = useRef(returnTo);

  useEffect(() => {
    fallback.current = returnTo;
  }, [returnTo]);

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      returnFocus(opener, () => fallback.current?.current ?? null);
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
    onPointerDown(event) {
      // Only the backdrop reports the dialog itself: the content covers all of its box.
      pressedBeside.current = event.target === ref.current;
    },
    onClick(event) {
      // Selecting text in a field and letting go outside also ends in a click on the backdrop.
      if (event.target === ref.current && pressedBeside.current) close();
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
