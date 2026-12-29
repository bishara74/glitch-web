import { useEffect, useEffectEvent, useRef, useState } from "react";
import { elapsed, moment, type Moment } from "./elapsed";

type Delivery = { recipient: string; challenge: string };
type Details = {
  recipient: string;
  delivery: Delivery | null;
  code: string;
  /** When the address was typed, or its code sent. */
  since: Moment | null;
};

const empty: Details = { recipient: "", delivery: null, code: "", since: null };
const retention = 600_000;

/** `onCodeExpired` is only called for a sent code whose time ran out in front of the person. */
export function useCodeDetails(sheetOpen: boolean, onCodeExpired: () => void) {
  const [details, setDetails] = useState(empty);
  const { delivery, since } = details;
  const openedAt = useRef<Moment | null>(null);

  function isOver() {
    return since !== null && elapsed(since) >= retention;
  }

  function expire() {
    setDetails((current) => (current === details ? empty : current));
    const opened = openedAt.current;
    if (!sheetOpen || !delivery || !since || !opened) return;
    // A code that ran out behind a closed sheet leaves without a word.
    if (elapsed(since, opened) < retention) onCodeExpired();
  }

  // A check of older details can still fire before its effect is cleaned up.
  const onOver = useEffectEvent((start: Moment) => {
    if (start === since) expire();
  });

  useEffect(() => {
    openedAt.current = sheetOpen ? moment() : null;
  }, [sheetOpen]);

  useEffect(() => {
    if (!since) return;
    const start = since;
    const allowed = sheetOpen || delivery ? retention : 0;
    let timer: number;
    function wait() {
      timer = window.setTimeout(check, Math.max(0, allowed - elapsed(start)));
    }
    function check() {
      window.clearTimeout(timer);
      if (elapsed(start) >= allowed) onOver(start);
      else wait();
    }

    wait();
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [since, delivery, sheetOpen]);

  return {
    ...details,
    isOver,
    expire,
    typeRecipient(recipient: string) {
      setDetails({ ...empty, recipient, since: recipient ? moment() : null });
    },
    delivered(recipient: string, delivery: Delivery) {
      setDetails({ recipient, delivery, code: "", since: moment() });
    },
    changeRecipient() {
      setDetails((current) => ({ ...current, delivery: null, code: "" }));
    },
    typeCode(code: string) {
      setDetails((current) => ({ ...current, code }));
    },
  };
}
