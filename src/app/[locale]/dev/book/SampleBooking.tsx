"use client";

import type { ComponentProps } from "react";
import { BookView } from "@/features/booking/BookView";
import type { CreateBookingResult } from "@/features/booking/createBookingTypes";
import { useRouter } from "@/i18n/navigation";

export type SampleAnswer = Extract<CreateBookingResult, { ok: false }>["reason"] | "sent" | "found";

type SampleBookingProps = Omit<ComponentProps<typeof BookView>, "book" | "find" | "onSent"> & {
  /** What pressing Book answers here, where nothing is sent anywhere. */
  answer: SampleAnswer;
  /** The stations the answer names. */
  named: string[];
};

export function SampleBooking({ answer, named, ...view }: SampleBookingProps) {
  const router = useRouter();
  return (
    <BookView
      {...view}
      book={async () =>
        answer === "sent" || answer === "found"
          ? { ok: true, id: "sample" }
          : { ok: false, reason: answer, stations: named }
      }
      find={async () =>
        answer === "found" ? { status: "found", id: "sample" } : { status: "unavailable" }
      }
      onSent={(_id, isEarlier) =>
        router.push(`/dev/book/done?state=waiting${isEarlier ? "&earlier=1" : ""}`)
      }
    />
  );
}
