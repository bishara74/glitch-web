"use client";

import { useRef, useState } from "react";
import { keepUnanswered } from "@/features/booking/unanswered";
import { dropDraft } from "@/features/booking/draft";
import { markForgotten } from "./forgotten";
import type { Forget } from "./types";
import { answerWithinMs } from "./useCancel";

/** Sends "Remove from this browser", then empties what the tab keeps and loads the page anew. */
export function useForget(forget: Forget, reload: () => void) {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  function settle({ ok }: { ok: boolean }) {
    if (!ok) return setFailed(true);
    dropDraft();
    keepUnanswered(null);
    markForgotten();
    reload();
  }

  async function send() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setFailed(false);
    const answer = forget();
    let timer: number | undefined;
    const late = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => resolve(null), answerWithinMs);
    });
    try {
      const result = await Promise.race([answer, late]);
      if (result) settle(result);
      else {
        setFailed(true);
        // A late answer still counts.
        void answer.then(settle, () => {});
      }
    } catch {
      setFailed(true);
    } finally {
      window.clearTimeout(timer);
      busy.current = false;
      setPending(false);
    }
  }

  return { pending, failed, send };
}
