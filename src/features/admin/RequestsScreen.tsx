"use client";

import { useTranslations } from "next-intl";
import { startTransition, useRef, useState } from "react";
import { countOf } from "@/i18n/format";
import { liveIsStale } from "@/lib/time";
import { Button } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import { OfflineBar } from "@/ui/OfflineBar";
import { useOffline } from "@/ui/useOffline";
import type { DecisionResult } from "./decision-result";
import { LiveDataOld } from "./LiveDataOld";
import { RecentRequests } from "./RecentRequests";
import { RefuseDialog } from "./RefuseDialog";
import type { Pending } from "./RequestAnswers";
import { RequestCard } from "./RequestCard";
import { isFinal, secondsLeft } from "./requestView";
import type { BookingRequest, RequestsData } from "./requests";
import { useAutoRefresh } from "./useAutoRefresh";
import { useRequestCards } from "./useRequestCards";
import { useServerNow } from "./useServerNow";
import { useTabCount } from "./useTabCount";

export type Decide = (form: FormData) => Promise<DecisionResult>;

export function RequestsScreen({
  data,
  decide,
  refresh,
}: {
  /** Null: it could not be read this time. */
  data: RequestsData | null;
  decide: Decide;
  refresh?: () => void;
}) {
  const t = useTranslations("requestsPage");
  const title = useTranslations("admin")("requests");
  const offline = useOffline();
  const [last, setLast] = useState(data);
  if (data && data !== last) setLast(data);
  const shown = data ?? last;
  const now = useServerNow(shown?.asOf ?? new Date(0).toISOString());
  const { stale, attempt } = useAutoRefresh(data?.asOf ?? null, refresh);
  const { cards, arrived, setResult, clear } = useRequestCards(data);
  const busy = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlyMap<string, Pending>>(new Map());
  const [refusing, setRefusing] = useState<BookingRequest | null>(null);
  const [said, setSaid] = useState({ key: 0, text: "" });
  const [heard, setHeard] = useState(arrived?.asOf);
  const say = (text: string) => setSaid((before) => ({ key: before.key + 1, text }));

  if (arrived && arrived.asOf !== heard) {
    setHeard(arrived.asOf);
    const [first, ...others] = arrived.requests;
    if (first) {
      say(
        others.length
          ? t("arrivedMany", countOf(arrived.requests.length))
          : t("arrivedOne", { name: first.customerName }),
      );
    }
  }
  // One whose time ran out is listed a little longer, but nobody waits for an answer to it.
  const inTime = (request: BookingRequest) => secondsLeft(request.expiresAt, now) > 0;
  useTabCount(data ? data.waiting.filter(inTime).length : null, title, data?.asOf);

  const answerable = cards.filter(({ gone, result }) => !gone && !isFinal(result));
  const open = answerable.filter(({ request }) => inTime(request));
  const first = open[0];

  function send(request: BookingRequest, decision: Pending, extra: Record<string, string> = {}) {
    if (offline || busy.current.has(request.id)) return;
    busy.current.add(request.id);
    setPending((before) => new Map(before).set(request.id, decision));
    setResult(request.id, null);
    const form = new FormData();
    for (const [name, value] of Object.entries({ bookingId: request.id, decision, ...extra })) {
      form.set(name, value);
    }
    startTransition(async () => {
      let result: DecisionResult;
      try {
        result = await decide(form);
      } catch {
        result = "unavailable";
      }
      busy.current.delete(request.id);
      setPending((before) => {
        const after = new Map(before);
        after.delete(request.id);
        return after;
      });
      setResult(request.id, result);
      say(`${request.customerName}: ${t(`results.${result}`)}`);
    });
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-5">
      <OfflineBar offline={offline}>{t("offline")}</OfflineBar>
      <div role="status">
        {!offline && shown && (stale || !data) && (
          <p className="type-text-strong flex flex-wrap items-center justify-between gap-3 bg-surface-raised p-3 inset-ring-2 inset-ring-danger">
            {t("stale")}
            <Button kind="secondary" onClick={() => void attempt()}>
              {t("retry")}
            </Button>
          </p>
        )}
      </div>
      <LiveDataOld old={shown !== null && liveIsStale(shown.liveAt, now)} />
      {!shown ? (
        <CutCard className="grid gap-4">
          <p role="alert" className="type-text-strong">
            {t("loadError")}
          </p>
          <Button
            kind="secondary"
            unavailable={offline ? t("offlineShort") : undefined}
            onClick={() => void attempt()}
          >
            {t("retry")}
          </Button>
        </CutCard>
      ) : (
        <>
          <section aria-labelledby="waiting-title" className="grid grid-cols-1 gap-3">
            <h2 id="waiting-title" className="type-title">
              {t("waiting")}
              {open.length > 0 && " "}
              {open.length > 0 && <span className="ms-2">{open.length}</span>}
            </h2>
            {cards.length === 0 && (
              <CutCard>
                <p className="type-empty text-ink-muted">{t("empty")}</p>
              </CutCard>
            )}
            <ul className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
              {cards.map(({ request, gone, result }) => (
                <RequestCard
                  key={request.id}
                  request={request}
                  gone={gone}
                  result={result}
                  outcome={shown.recent.find((one) => one.id === request.id)?.outcome}
                  now={now}
                  utcOffsetMinutes={shown.utcOffsetMinutes}
                  main={request.id === first?.request.id}
                  offline={offline}
                  pending={pending.get(request.id)}
                  onAnswer={(decision) =>
                    send(
                      request,
                      decision,
                      request.lookalike && decision !== "confirm"
                        ? { ggleapBooking: request.lookalike }
                        : {},
                    )
                  }
                  onRefuse={() => !busy.current.has(request.id) && setRefusing(request)}
                  onClear={() => clear(request.id)}
                />
              ))}
            </ul>
          </section>
          <RecentRequests
            recent={shown.recent}
            now={now}
            utcOffsetMinutes={shown.utcOffsetMinutes}
          />
        </>
      )}
      {refusing && shown && (
        <RefuseDialog
          request={refusing}
          now={now}
          utcOffsetMinutes={shown.utcOffsetMinutes}
          offline={offline}
          onClose={() => setRefusing(null)}
          onRefuse={(reason) => {
            setRefusing(null);
            send(refusing, "refuse", { reason });
          }}
        />
      )}
      <p role="status" className="sr-only">
        <span key={said.key}>{said.text}</span>
      </p>
    </div>
  );
}
