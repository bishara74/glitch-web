"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Where the desktop's panel takes over from the sheet: Tailwind's `lg`. */
const wideScreen = "(min-width: 64rem)";

/** Whether the booking sheet is open, and where the keyboard goes when it closes. */
export function useBookingSheet() {
  const [isOpen, setOpen] = useState(false);
  /* The sheet is built at its first opening and then stays, so that it can slide away. */
  const [isUsed, setUsed] = useState(false);
  const continueRef = useRef<HTMLButtonElement>(null);
  const toDay = useRef(false);

  const open = useCallback(() => {
    setUsed(true);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const changeDay = useCallback(() => {
    toDay.current = true;
    setOpen(false);
  }, []);

  useEffect(() => {
    if (isOpen || !toDay.current) return;
    toDay.current = false;
    // After the closed sheet has given focus back to Continue (returnFocus.ts).
    queueMicrotask(() => {
      const button = document.querySelector<HTMLElement>("[data-day-button=map]");
      button?.scrollIntoView?.({ block: "nearest" });
      button?.click();
    });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || typeof window.matchMedia !== "function") return;
    const wide = window.matchMedia(wideScreen);
    const leave = () => {
      if (wide.matches) setOpen(false);
    };
    wide.addEventListener("change", leave);
    return () => wide.removeEventListener("change", leave);
  }, [isOpen]);

  return { isOpen, isUsed, open, close, changeDay, continueRef };
}
