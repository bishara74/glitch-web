"use client";

import { useEffect, useRef } from "react";
import { takeForgottenNotice } from "@/features/booking/forgotten";

/** After the page loaded anew: says that the bookings were removed, and takes the keyboard. */
export function RemovedNotice({ text }: { text: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const place = line.current;
    if (!place || !takeForgottenNotice()) return;
    place.textContent = text;
    place.focus();
  }, [text]);
  return (
    <div role="status">
      <p ref={line} tabIndex={-1} className="type-text-strong empty:sr-only" />
    </div>
  );
}
