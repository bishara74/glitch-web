"use client";

import { useTranslations } from "next-intl";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { useReloadWhenForgotten } from "@/features/account/bookings/useReloadWhenForgotten";
import { useAutoRefresh } from "@/features/admin/useAutoRefresh";
import { useServerNow } from "@/features/admin/useServerNow";
import type { CustomerRequestAnswer } from "@/server/booking/customer-request";
import { Button, ButtonLink } from "@/ui/Button";
import { Mark } from "@/ui/Mark";
import { OfflineBar } from "@/ui/OfflineBar";
import { useOffline } from "@/ui/useOffline";
import { type Payment, RequestSummary, RequestWhen } from "./RequestSummary";
import { useRequestPace } from "./useRequestPace";

interface RequestScreenProps {
  answer: CustomerRequestAnswer;
  payment: Payment | null;
  utcOffsetMinutes: number | null;
  /** The site's header: always there on a desktop, on a phone only where the account is needed. */
  header: ReactNode;
  /** Reached by a press for something else, which was not sent: this request had arrived. */
  isEarlier?: boolean;
}

/** "Booked", and every other way a request can stand (docs/design/Main-phone.dc.html, isDone). */
export function RequestScreen(props: RequestScreenProps) {
  const t = useTranslations("requestPage");
  const router = useRouter();
  const isOffline = useOffline();
  const [isTrying, startTransition] = useTransition();
  useReloadWhenForgotten();

  /* A reading that failed does not take away what was read before. */
  const [kept, setKept] = useState(props.answer);
  const failedAgain = props.answer.status === "unavailable" && kept.status === "ready";
  if (kept !== props.answer && !failedAgain) setKept(props.answer);
  const request = kept.status === "ready" ? kept.request : null;
  const key = request ? request.state : kept.status;

  const everyMs = useRequestPace({ state: key, endsAt: request?.endsAt, asOf: request?.asOf });
  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);
  const { stale, attempt } = useAutoRefresh(
    request?.asOf ?? null,
    everyMs === null ? undefined : refresh,
    everyMs ?? undefined,
  );
  /* Next.js keeps a page that was left, and shows it again as it was. */
  const wasShown = useRef(false);
  const askAgain = useEffectEvent(() => void attempt());
  useEffect(() => {
    if (wasShown.current) askAgain();
    wasShown.current = true;
  }, []);

  const title = request
    ? t(`${request.state}Title`)
    : t(
        kept.status === "not_found"
          ? "notFoundTitle"
          : kept.status === "signed_out"
            ? "signedOutTitle"
            : "unavailableTitle",
      );

  /* Said when it changes, not when the page opens. */
  const [seen, setSeen] = useState({ key, isNews: false });
  if (seen.key !== key) setSeen({ key, isNews: true });
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // What had the keyboard may have gone with the old state.
    if (seen.isNews && document.activeElement === document.body) heading.current?.focus();
  }, [seen]);

  const lead = request
    ? request.state === "refused"
      ? `${t(`reasons.${request.refusalReason ?? "other"}`)} ${t("refusedLead")}`
      : request.state === "waiting" || request.state === "confirmed"
        ? null
        : t(`${request.state}Lead`)
    : t(
        kept.status === "not_found"
          ? "notFoundLead"
          : kept.status === "signed_out"
            ? "signedOutLead"
            : "unavailableLead",
      );
  const isLost = request ? ["refused", "expired", "failed"].includes(request.state) : false;
  const showsHeader = kept.status !== "ready";
  /* Only while it is true: a page left open passes the last minute by itself. */
  const now = useServerNow(request?.asOf ?? new Date(0).toISOString());
  const until = request?.cancel.state === "open" ? request.cancel.until : null;
  const cancelMinutes =
    request && until && now.getTime() <= Date.parse(until)
      ? Math.round((Date.parse(request.startsAt) - Date.parse(until)) / 60_000)
      : null;

  return (
    <>
      <div className={showsHeader ? "" : "max-lg:hidden"}>{props.header}</div>
      <div className="-mx-(--margin)">
        <OfflineBar offline={isOffline}>{t("offline")}</OfflineBar>
      </div>
      <main
        className={`mx-auto flex w-full max-w-97.5 grow flex-col gap-7 pb-4 ${showsHeader ? "pt-7" : "pt-18 lg:pt-7"}`}
      >
        {!showsHeader && <Mark className="size-16" />}
        <div>
          <h1 ref={heading} tabIndex={-1} className="type-confirmation text-balance break-words">
            {title}
          </h1>
          {props.isEarlier && request && <p className="type-text-strong pb-3">{t("earlier")}</p>}
          {lead && <p className="type-body pb-3">{lead}</p>}
          {request && <RequestWhen request={request} utcOffsetMinutes={props.utcOffsetMinutes} />}
        </div>
        <p role="status" className="sr-only">
          {seen.isNews ? title : ""}
        </p>
        {request && (
          <RequestSummary
            request={request}
            payment={props.payment}
            utcOffsetMinutes={props.utcOffsetMinutes}
            cancelMinutes={cancelMinutes}
          />
        )}
        <div role="status">
          {(stale || failedAgain) && !isOffline && <p className="type-note-strong">{t("stale")}</p>}
        </div>
        <div className="mt-auto grid gap-2 lg:mt-0">
          {kept.status === "unavailable" && (
            <Button busy={isTrying} onClick={refresh}>
              {t("retry")}
            </Button>
          )}
          {/* While it waits, this is where it is withdrawn. Amber only once it is booked. */}
          {(request?.state === "confirmed" || request?.state === "waiting") && (
            <ButtonLink
              href="/account/bookings"
              kind={request.state === "confirmed" ? "main" : "secondary"}
            >
              {t("myBookings")}
            </ButtonLink>
          )}
          {/* One link in every state, so that the keyboard stays on it when the state changes. */}
          <ButtonLink href="/book" kind={isLost ? "main" : "secondary"}>
            {t(
              isLost ? "bookAgain" : request && request.state !== "waiting" ? "newBooking" : "map",
            )}
          </ButtonLink>
        </div>
      </main>
    </>
  );
}
