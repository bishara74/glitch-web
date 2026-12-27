"use client";

import { useEffect } from "react";

/** "(2) طلبات الحجز" on the browser's tab, so a waiting request shows from another tab. */
export function useTabCount(count: number | null, title: string, asOf: string | undefined) {
  useEffect(() => {
    const before = document.title;
    return () => {
      document.title = before;
    };
  }, []);
  // After every reading: a refresh may have put the page's own title back.
  useEffect(() => {
    if (count !== null) document.title = count > 0 ? `(${count}) ${title}` : title;
  }, [count, title, asOf]);
}
