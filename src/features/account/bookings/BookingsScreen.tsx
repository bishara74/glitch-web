"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { useAutoRefresh } from "@/features/admin/useAutoRefresh";
import { openSignIn } from "@/features/account/openSignIn";
import { Button, ButtonLink } from "@/ui/Button";
import { OfflineBar } from "@/ui/OfflineBar";
import { useOffline } from "@/ui/useOffline";
import { BookingList } from "./BookingList";
import { RemovedNotice } from "./RemovedNotice";
import { RemoveFromBrowser } from "./RemoveFromBrowser";
import type { BookingsAnswer, Cancel, Forget } from "./types";
import { useForget } from "./useForget";
import { useReloadWhenForgotten } from "./useReloadWhenForgotten";

const whileWaiting = 10_000;
const otherwise = 60_000;

/** "My bookings": upcoming and past, kept true like the page of one request. */
export function BookingsScreen({
  answer,
  cancel,
  forget,
  reload,
  refresh,
  utcOffsetMinutes,
}: {
  answer: BookingsAnswer;
  cancel: Cancel;
  forget: Forget;
  /** Loads the page anew, so that nothing kept from before is left. */
  reload: () => void;
  /** Asks the server again; the dev samples leave it out. */
  refresh?: () => void;
  utcOffsetMinutes: number | null;
}) {
  const t = useTranslations("myBookings");
  const r = useTranslations("requestPage");
  const offline = useOffline();
  const [isTrying, startTransition] = useTransition();

  /* A reading that failed does not take away what was read before. */
  const [kept, setKept] = useState(answer);
  const failedAgain = answer.status === "unavailable" && kept.status === "ready";
  if (kept !== answer && !failedAgain) setKept(answer);
  const data = kept.status === "ready" ? kept : null;
  const removal = useForget(forget, reload);
  const [isAsked, setAsked] = useState(false);
  useReloadWhenForgotten();

  const isWaiting = data?.upcoming.some(({ state }) => state === "waiting");
  const ask = useCallback(() => startTransition(() => refresh?.()), [refresh]);
  const { stale: isStale, attempt } = useAutoRefresh(
    data?.asOf ?? null,
    refresh ? ask : undefined,
    kept.status === "unavailable" || isWaiting ? whileWaiting : otherwise,
  );
  /* Next.js keeps a page that was left, and shows it again as it was. */
  const wasShown = useRef(false);
  const askAgain = useEffectEvent(() => void attempt());
  useEffect(() => {
    if (wasShown.current) askAgain();
    wasShown.current = true;
  }, []);

  return (
    <>
      <div className="-mx-(--margin)">
        <OfflineBar offline={offline}>{t("offline")}</OfflineBar>
      </div>
      <main className="mx-auto flex w-full max-w-97.5 grow flex-col gap-4 pt-4 pb-4 lg:pt-2">
        <h1 className="type-headline">{t("title")}</h1>
        <div role="status">
          {(isStale || failedAgain) && !offline && <p className="type-note-strong">{r("stale")}</p>}
        </div>
        <RemovedNotice text={t("removed")} />
        {data ? (
          <BookingList
            data={data}
            cancel={cancel}
            refresh={refresh ? ask : undefined}
            utcOffsetMinutes={utcOffsetMinutes}
            offline={offline}
            isAskedBelow={isAsked}
          >
            {!data.isSignedIn && (
              <div className="mt-1 grid gap-4">
                <div className="grid justify-items-start">
                  <p className="type-note text-ink-muted">{t("guestHint")}</p>
                  <Button kind="quiet" onClick={(event) => openSignIn(event.currentTarget)}>
                    {t("signIn")}
                  </Button>
                </div>
                {data.upcoming.length + data.past.length > 0 && (
                  <RemoveFromBrowser
                    isWaiting={data.upcoming.some(({ state }) => state === "waiting")}
                    offline={offline}
                    pending={removal.pending}
                    failed={removal.failed}
                    asking={isAsked}
                    onAsk={setAsked}
                    onConfirm={() => void removal.send()}
                  />
                )}
              </div>
            )}
          </BookingList>
        ) : kept.status === "signed_out" ? (
          <div className="grid gap-4">
            <p className="type-lead">{t("signedOutTitle")}</p>
            <Button onClick={(event) => openSignIn(event.currentTarget)}>{t("signIn")}</Button>
            <ButtonLink href="/book" kind="secondary">
              {t("book")}
            </ButtonLink>
          </div>
        ) : (
          <div className="grid gap-4">
            <p className="type-lead">{t("unavailableTitle")}</p>
            <p className="type-body">{t("unavailableLead")}</p>
            <Button
              busy={isTrying}
              unavailable={offline ? t("needInternet") : undefined}
              onClick={ask}
            >
              {r("retry")}
            </Button>
          </div>
        )}
      </main>
    </>
  );
}
