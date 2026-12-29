"use client";

import { BookingsScreen } from "@/features/account/bookings/BookingsScreen";
import type { BookingsAnswer, CancelResult } from "@/features/account/bookings/types";
import type { SampleCancel } from "./sample";

/** Answers a cancel as the address asks: `?cancel=too_late`, `lost`, `slow`. */
export function SampleBookings({
  answer,
  cancel,
  forget,
}: {
  answer: BookingsAnswer;
  cancel: SampleCancel;
  forget: "ok" | "fails";
}) {
  async function send(): Promise<CancelResult> {
    if (cancel === "slow") await new Promise((done) => setTimeout(done, 60_000));
    if (cancel === "lost") throw new Error("No answer");
    return cancel === "ok" || cancel === "slow" ? { ok: true } : { ok: false, reason: cancel };
  }
  return (
    <BookingsScreen
      answer={answer}
      cancel={send}
      // There is no cookie to take here: the page only loads anew and says so.
      forget={async () => ({ ok: forget === "ok" })}
      reload={() => window.location.reload()}
      utcOffsetMinutes={null}
    />
  );
}
