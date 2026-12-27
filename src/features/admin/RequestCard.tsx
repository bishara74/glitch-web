"use client";

import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef } from "react";
import { Button } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import type { DecisionResult } from "./decision-result";
import { DecidedExtras } from "./DecidedExtras";
import { RequestAnswers, type AnswerProps } from "./RequestAnswers";
import { RequestFacts } from "./RequestFacts";
import { RequestResult } from "./RequestResult";
import { RequestMeter, RequestTimeLeft } from "./RequestTimeLeft";
import { isFinal, secondsLeft } from "./requestView";
import type { BookingRequest, DecidedRequest } from "./requests";
import { useSettled } from "./useSettled";
import type { MessageWords } from "./whatsapp";

type Props = AnswerProps & {
  now: Date;
  utcOffsetMinutes: number | null;
  result: DecisionResult | undefined;
  /** It no longer waits. */
  gone: boolean;
  outcome: DecidedRequest["outcome"] | undefined;
  onClear: () => void;
  /** How the recent list tells it, once it does. */
  decided: DecidedRequest | undefined;
  words: MessageWords;
};

export function RequestCard(props: Props) {
  const { request, now, gone, outcome, onClear } = props;
  // What the data says now beats what a press said before.
  const overtaken = gone && outcome !== undefined && !agrees(props.result, outcome);
  const result = overtaken ? undefined : props.result;
  const t = useTranslations("requestsPage");
  const nameId = useId();
  const item = useRef<HTMLLIElement>(null);
  const held = useRef(false);
  const tallest = useRef({ width: 0, height: 0 });
  const isSteady = useSettled(String(gone && props.decided?.outcome));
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

  // A card never gets shorter, so the ones below stay where they are until it is cleared.
  useLayoutEffect(() => {
    const card = item.current;
    if (!card) return;
    if (card.offsetWidth !== tallest.current.width) {
      card.style.minHeight = "";
      tallest.current = { width: card.offsetWidth, height: 0 };
    }
    tallest.current.height = Math.max(tallest.current.height, card.offsetHeight);
    card.style.minHeight = `${tallest.current.height}px`;
  });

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
      className="grid min-w-0 grid-cols-1"
      onFocus={() => (held.current = true)}
      onBlur={(event) => {
        const to = event.relatedTarget;
        if (to && !event.currentTarget.contains(to)) held.current = false;
      }}
    >
      {settled ? (
        <CutCard className="grid grid-cols-1 content-start gap-3">
          {name}
          {result ? (
            <RequestResult result={result} />
          ) : (
            <p className="type-text-strong">
              {t("gone")} {outcome && t(`outcomes.${outcome}`)}
            </p>
          )}
          {gone && props.decided && (
            <DecidedExtras
              one={props.decided}
              words={props.words}
              utcOffsetMinutes={props.utcOffsetMinutes}
            />
          )}
          <Button
            kind="secondary"
            aria-label={t("clearFor", { name: request.customerName })}
            // What arrives above moves this button down, maybe from under a thumb.
            onClick={(event) => {
              const moved = gone && props.decided !== undefined;
              if (!moved || event.detail === 0 || isSteady()) onClear();
            }}
          >
            {t("clear")}
          </Button>
        </CutCard>
      ) : (
        <CutCard
          className={`grid grid-cols-1 content-start gap-4 ${asking ? "inset-ring-2 inset-ring-ink" : ""}`}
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
          {seconds > 0 ? (
            <RequestAnswers {...props} />
          ) : (
            <p className="type-text-strong p-3 inset-ring inset-ring-line">{t("timeUp")}</p>
          )}
          {result && <RequestResult result={result} />}
        </CutCard>
      )}
    </li>
  );
}

/** The press's answer says the same as the outcome, in more words. */
const agrees = (result: DecisionResult | undefined, outcome: DecidedRequest["outcome"]) =>
  result === outcome || (result === "in_ggleap" && outcome === "confirmed");

const totalSeconds = (request: BookingRequest) =>
  (Date.parse(request.expiresAt) - Date.parse(request.requestedAt)) / 1000;
