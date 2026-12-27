"use client";

import { type ReactNode, type RefObject, useId } from "react";
import { useKeyboardRoom } from "@/ui/useKeyboardRoom";
import { useModal } from "@/ui/useModal";
import { Button } from "@/ui/Button";

interface FrameProps {
  open: boolean;
  onClose: () => void;
  returnTo: RefObject<HTMLElement | null>;
  title: string;
  closeLabel: string;
  footer: ReactNode;
  children: ReactNode;
  /** Nothing above the footer can be used, and Escape does nothing. */
  isFrozen?: boolean;
}

/* The attribute, which React does not write for autoFocus. Without it Chrome gives the focus of an
   opening dialog to the scrolling box round the button. */
const takeFirstFocus = (button: HTMLButtonElement | null) => button?.setAttribute("autofocus", "");

/**
 * The shared sheet's look and behaviour, but as the booking pictures draw it: 660px high, and the
 * title scrolls away with the content.
 */
export function BookingSheetFrame(props: FrameProps) {
  const { open, onClose, returnTo, title, closeLabel, footer, children } = props;
  const titleId = useId();
  const modal = useModal(open, onClose, returnTo);
  useKeyboardRoom(modal.ref, open);
  return (
    <dialog
      {...modal}
      onKeyDown={(event) => {
        // A modal dialog is out of reach of `inert` above it, and a second Escape would close it.
        if (props.isFrozen && event.key === "Escape") event.preventDefault();
        modal.onKeyDown(event);
      }}
      aria-labelledby={titleId}
      data-surface=""
      className="sheet h-[41.25rem]"
    >
      <div className="flex h-full max-h-[inherit] flex-col overflow-y-auto bg-surface text-ink">
        <span aria-hidden="true" className="mt-2.5 mb-1.5 h-1 w-10 flex-none self-center bg-line" />
        <div inert={props.isFrozen} className="sheet-body grid-cols-1 content-start">
          <header className="flex flex-wrap items-center justify-between gap-x-3">
            <h2 id={titleId} className="type-sheet-title">
              {title}
            </h2>
            <Button ref={takeFirstFocus} kind="quiet" onClick={onClose} className="px-3">
              {closeLabel}
            </Button>
          </header>
          {children}
        </div>
        <footer className="sheet-footer grid-cols-1">{footer}</footer>
      </div>
    </dialog>
  );
}
