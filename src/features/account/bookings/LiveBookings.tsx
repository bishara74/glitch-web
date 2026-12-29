"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { cancelMyBooking, forgetThisBrowser } from "@/features/account/bookingActions";
import { BookingsScreen } from "./BookingsScreen";
import type { BookingsAnswer } from "./types";

export function LiveBookings(props: { answer: BookingsAnswer; utcOffsetMinutes: number | null }) {
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  return (
    <BookingsScreen
      {...props}
      cancel={cancelMyBooking}
      forget={forgetThisBrowser}
      reload={() => window.location.reload()}
      refresh={refresh}
    />
  );
}
