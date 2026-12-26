"use client";

import { type ReactNode, type RefObject, useId } from "react";
import { Button } from "./Button";
import { cut } from "./cut";
import { useKeyboardRoom } from "./useKeyboardRoom";
import { useModal } from "./useModal";

interface SheetProps {
  open: boolean;
  /** Escape, a press beside the sheet, and the button in its corner all ask for this. */
  onClose: () => void;
  /**
   * Where focus goes when the button that opened it is gone, as when its booking was removed: the
   * list, with tabIndex={-1}. Remove the button before closing, or in the same update.
   */
  returnTo?: RefObject<HTMLElement | null>;
  title: string;
  /** The word in the corner that closes it: "Change stations". It gets the focus first. */
  closeLabel: string;
  /** Short account forms sit in the centre on wide screens. */
  centerOnDesktop?: boolean;
  /** Stays in view under the content: the price and the main action. */
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Slides up from the bottom of the screen. Only its middle scrolls, until large text or a keyboard
 * leaves too little room for that: then all of it does.
 */
export function Sheet({
  open,
  onClose,
  returnTo,
  title,
  closeLabel,
  centerOnDesktop = false,
  footer,
  children,
}: SheetProps) {
  const titleId = useId();
  const modal = useModal(open, onClose, returnTo);
  useKeyboardRoom(modal.ref, open);
  return (
    <dialog
      {...modal}
      aria-labelledby={titleId}
      data-surface=""
      className={`sheet ${centerOnDesktop ? "sheet-centered" : ""}`}
    >
      <div
        className={`flex max-h-[inherit] flex-col overflow-y-auto bg-surface text-ink ${centerOnDesktop ? cut("lg") : ""}`}
      >
        <span
          aria-hidden="true"
          className={`mt-2.5 mb-1.5 h-1 w-10 flex-none self-center bg-line ${centerOnDesktop ? "lg:hidden" : ""}`}
        />
        <header className="flex flex-none flex-wrap items-center justify-between gap-x-3 px-4 pt-1">
          <h2 id={titleId} className="type-sheet-title">
            {title}
          </h2>
          <Button kind="quiet" onClick={onClose} className="px-3">
            {closeLabel}
          </Button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-footer">{footer}</footer>}
      </div>
    </dialog>
  );
}
