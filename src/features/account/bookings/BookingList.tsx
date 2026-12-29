"use client";

import { useTranslations } from "next-intl";
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useServerNow } from "@/features/admin/useServerNow";
import { settleMs } from "@/features/admin/useSettled";
import type { CustomerRequest } from "@/server/booking/customer-request";
import { ButtonLink } from "@/ui/Button";
import { Segmented } from "@/ui/Segmented";
import { BookingCard } from "./BookingCard";
import { CancelDialog } from "./CancelDialog";
import type { Cancel, ReadyBookings } from "./types";
import { useCancel } from "./useCancel";
import { useDayTime } from "./useDayTime";
import { type Half, useKeptOrder } from "./useKeptOrder";

/** Says that a cancel worked, and takes the keyboard if the card took it away. */
function Done({ text }: { text: string }) {
  const line: RefObject<HTMLParagraphElement | null> = useRef(null);
  useEffect(() => {
    if (!text) return;
    // After the question has given the keyboard back, and only if that left it nowhere in particular.
    const timer = window.setTimeout(() => {
      const now = document.activeElement;
      const list = line.current?.closest("[tabindex='-1']:not(p)");
      if (now === document.body || now === list) line.current?.focus();
    });
    return () => window.clearTimeout(timer);
  }, [text]);
  return (
    <div role="status">
      {text && (
        <p ref={line} tabIndex={-1} className="type-text-strong">
          {text}
        </p>
      )}
    </div>
  );
}

/** The two halves, and cancelling from them. */
export function BookingList({
  data,
  cancel,
  refresh,
  utcOffsetMinutes,
  offline,
  isAskedBelow,
  children,
}: {
  data: ReadyBookings;
  cancel: Cancel;
  refresh?: () => void;
  utcOffsetMinutes: number | null;
  offline: boolean;
  /** A question of what stands below the list is open. */
  isAskedBelow: boolean;
  /** What stands below the list. A double tap is held there as on the cards. */
  children?: ReactNode;
}) {
  const t = useTranslations("myBookings");
  const dayTime = useDayTime(utcOffsetMinutes);
  const now = useServerNow(data.asOf);
  const { pending, tried, cancelled, problems, send } = useCancel(cancel, refresh);
  const { half, show, upcoming, past, done, find } = useKeptOrder(data, cancelled, tried);
  const [asking, setAsking] = useState<string | null>(null);
  const [last, setLast] = useState<{ id: string; withdraws: boolean } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  /* A card that moved up may meet a thumb on its way to the one that left. */
  const places = upcoming.map(({ id }) => id).join();
  const placed = useRef({ places, movedAt: -settleMs });
  useLayoutEffect(() => {
    if (placed.current.places === places) return;
    placed.current = { places, movedAt: performance.now() };
  }, [places]);

  /* The second press of a double tap on an answer lands on what was under the question. */
  const closedAt = useRef(-settleMs);
  const isAsking = asking !== null || isAskedBelow;
  useLayoutEffect(() => {
    if (!isAsking) return;
    return () => {
      closedAt.current = performance.now();
    };
  }, [isAsking]);
  const holdPointer = (event: MouseEvent) => {
    if (event.detail === 0 || performance.now() - closedAt.current >= settleMs) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const isTooLate = ({ cancel: { state, until } }: CustomerRequest) =>
    state === "too_late" || (until !== null && now.getTime() > Date.parse(until));

  const asked = asking ? find(asking) : undefined;
  if (asking && (!asked || asked.cancel.state === "closed")) setAsking(null);

  /* Also when the answer was lost and only the next reading shows that it was done. */
  const ended = last && done.has(last.id) ? find(last.id) : undefined;
  const said = ended ? t(last?.withdraws ? "withdrawn" : "cancelled", dayTime(ended.startsAt)) : "";

  const list = half === "upcoming" ? upcoming : past;
  return (
    <>
      <Segmented<Half>
        label={t("filter")}
        options={[
          { value: "upcoming", label: t("upcoming") },
          { value: "past", label: t("past") },
        ]}
        value={half}
        onChange={(value) => value && show(value)}
      />
      <div
        ref={panel}
        tabIndex={-1}
        onClickCapture={holdPointer}
        className="flex grow flex-col gap-3"
      >
        <Done text={said} />
        {/* A card that the next reading dropped takes its own line with it. */}
        {[...problems]
          .filter(([id]) => !find(id))
          .map(([id, problem]) => (
            <p key={id} role="alert" className="type-error text-ink">
              {t(`problems.${problem}`)}
            </p>
          ))}
        {list.length === 0 ? (
          <div className="grid gap-4 pt-4">
            <p className="type-empty text-ink-muted">
              {t(half === "upcoming" ? "emptyUpcoming" : "emptyPast")}
            </p>
            {half === "upcoming" && <ButtonLink href="/book">{t("book")}</ButtonLink>}
          </div>
        ) : (
          <ul className="grid gap-3">
            {list.map((request) => (
              <BookingCard
                key={request.id}
                request={request}
                utcOffsetMinutes={utcOffsetMinutes}
                cutoffMinutes={data.cutoffMinutes}
                isUpcoming={half === "upcoming"}
                isTooLate={isTooLate(request)}
                offline={offline}
                pending={pending.has(request.id)}
                problem={request.state === "cancelled" ? null : (problems.get(request.id) ?? null)}
                onCancel={() => {
                  if (performance.now() - placed.current.movedAt >= settleMs) setAsking(request.id);
                }}
              />
            ))}
          </ul>
        )}
        {children}
      </div>
      {asked && asked.cancel.state !== "closed" && (
        <CancelDialog
          request={asked}
          utcOffsetMinutes={utcOffsetMinutes}
          cutoffMinutes={data.cutoffMinutes}
          isTooLate={isTooLate(asked)}
          offline={offline}
          returnTo={panel}
          onClose={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            setLast({ id: asked.id, withdraws: asked.state === "waiting" });
            void send(asked.id);
          }}
        />
      )}
    </>
  );
}
