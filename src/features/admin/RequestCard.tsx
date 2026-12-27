"use client";

import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef } from "react";
import { Button } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import type { DecisionResult } from "./decision-result";
import { RequestAnswers, type AnswerProps } from "./RequestAnswers";
import { RequestFacts } from "./RequestFacts";
import { RequestResult } from "./RequestResult";
import { RequestMeter, RequestTimeLeft } from "./RequestTimeLeft";
import { isFinal, secondsLeft } from "./requestView";
import type { BookingRequest, DecidedRequest } from "./requests";

type Props = AnswerProps & {
  now: Date;
  utcOffsetMinutes: number | null;
  result: DecisionResult | undefined;
  /** It no longer waits. */
  gone: boolean;
  outcome: DecidedRequest["outcome"] | undefined;
  onClear: () => void;
};

export function RequestCard(props: Props) {
  const { request, now, gone, outcome, onClear } = props;
  // It ran out, and then turned up confirmed in ggLeap: that is the news.
  const overtaken = gone && outcome === "confirmed" && props.result === "expired";
  const result = overtaken ? undefined : props.result;
  const t = useTranslations("requestsPage");
  const nameId = useId();
  const item = useRef<HTMLLIElement>(null);
  const held = useRef(false);
  const seconds = secondsLeft(request.expiresAt, now);
  const settled = gone || isFinal(props.result);
  const asking = !settled && seconds > 0 && request.lookalike !== null;
  const view = settled
    ? "settled"
    : seconds === 0
      ? "late"
      : asking
        ? "asking"
        : String(request.clash);

  // The button that had the focus may be gone with the card's old face: keep the reader here.
  useLayoutEffect(() => {
    if (held.current && document.activeElement === document.body) item.current?.focus();
  }, [view]);

  const name = (
    <div className="min-w-0 flex-[1_1_8rem]">
      <h3 id={nameId} className="type-panel-title break-words">
        <bdi>{request.customerName}</bdi>
      </h3>
      <p className="type-note text-ink-muted">
        {t("code")} <bdi className="type-text-strong text-ink">{request.code}</bdi>
      </p>
    </div>
  );

  return (
    <li
      ref={item}
      tabIndex={-1}
      aria-labelledby={nameId}
      className="min-w-0"
      onFocus={() => (held.current = true)}
      onBlur={(event) => {
        const to = event.relatedTarget;
        if (to && !event.currentTarget.contains(to)) held.current = false;
      }}
    >
      {settled ? (
        <CutCard className="grid grid-cols-1 gap-3">
          {name}
          {result ? (
            <RequestResult result={result} />
          ) : (
            <p className="type-text-strong">
              {t("gone")} {outcome && t(`outcomes.${outcome}`)}
            </p>
          )}
          <Button
            kind="secondary"
            aria-label={t("clearFor", { name: request.customerName })}
            onClick={onClear}
          >
            {t("clear")}
          </Button>
        </CutCard>
      ) : (
        <CutCard
          className={`grid grid-cols-1 gap-4 ${asking ? "inset-ring-2 inset-ring-ink" : ""}`}
        >
          {asking && (
            <div className="-mx-4 -mt-4 bg-ink px-4 py-3 text-bg lg:-mx-6 lg:-mt-5.5 lg:px-6">
              <p className="type-headline">{t("question")}</p>
              <p className="type-text-strong">{t("questionWhy")}</p>
            </div>
          )}
          <div className="grid grid-cols-1 gap-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              {name}
              {seconds > 0 && <RequestTimeLeft seconds={seconds} />}
            </div>
            <RequestMeter seconds={seconds} total={totalSeconds(request)} />
          </div>
          <RequestFacts {...props} />
          {result && <RequestResult result={result} />}
          {seconds > 0 ? (
            <RequestAnswers {...props} />
          ) : (
            <p className="type-text-strong p-3 inset-ring inset-ring-line">{t("timeUp")}</p>
          )}
        </CutCard>
      )}
    </li>
  );
}

const totalSeconds = (request: BookingRequest) =>
  (Date.parse(request.expiresAt) - Date.parse(request.requestedAt)) / 1000;
