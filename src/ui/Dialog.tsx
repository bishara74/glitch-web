"use client";

import { type ReactNode, type RefObject, useId } from "react";
import { CutCard } from "./CutCard";
import { useModal } from "./useModal";

interface DialogProps {
  open: boolean;
  /** Escape and a press beside the dialog ask for this: always the harmless answer. */
  onClose: () => void;
  /**
   * Where focus goes when the button that opened it is gone, as when its booking was removed: the
   * list, with tabIndex={-1}. Remove the button before closing, or in the same update.
   */
  returnTo?: RefObject<HTMLElement | null>;
  title: string;
  /** What will happen, in a sentence or two. Read out together with the title. */
  children: ReactNode;
  /** The answers as Buttons, the harmless one first: it gets the focus. */
  actions: ReactNode;
}

/** A short question in the middle of the screen. Anything longer belongs in a Sheet. */
export function Dialog({ open, onClose, returnTo, title, children, actions }: DialogProps) {
  const id = useId();
  const modal = useModal(open, onClose, returnTo);
  return (
    <dialog
      {...modal}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      className="dialog"
    >
      <CutCard className="grid gap-5 text-ink">
        <div>
          <h2 id={`${id}-title`} className="type-sheet-title text-balance">
            {title}
          </h2>
          <div id={`${id}-body`} className="type-body mt-1 text-ink-muted">
            {children}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 *:flex-auto">{actions}</div>
      </CutCard>
    </dialog>
  );
}
