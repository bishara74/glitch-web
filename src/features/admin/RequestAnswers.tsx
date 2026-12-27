"use client";

import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef } from "react";
import { Button } from "@/ui/Button";
import { AlertIcon } from "@/ui/icons";
import type { BookingRequest } from "./requests";

export type Pending = "confirm" | "refuse" | "same" | "different";

export type AnswerProps = {
  request: BookingRequest;
  /** The request that runs out first has the screen's one amber button. */
  main: boolean;
  offline: boolean;
  pending: Pending | undefined;
  onAnswer: (decision: "confirm" | "same" | "different") => void;
  onRefuse: () => void;
};

/** How long presses are ignored after the buttons came to mean something else. */
const settleMs = 700;

export function RequestAnswers(props: AnswerProps) {
  const { request, main, offline, pending, onAnswer, onRefuse } = props;
  const t = useTranslations("requestsPage");
  const clashId = useId();
  const unavailable = offline ? t("offlineShort") : undefined;
  const name = request.customerName;
  const yesKind = main ? "main" : "secondary";

  // A refresh can change what a button here does just as a thumb comes down on it. The buttons
  // stay as they are for screen readers; the press is only dropped.
  const meaning = request.lookalike ?? (request.clash ? "clash" : "free");
  const seen = useRef(meaning);
  const changedAt = useRef(-settleMs);
  useLayoutEffect(() => {
    if (seen.current === meaning) return;
    seen.current = meaning;
    changedAt.current = performance.now();
  }, [meaning]);
  const press = (act: () => void) => {
    if (performance.now() - changedAt.current >= settleMs) act();
  };

  if (request.lookalike) {
    return (
      <div className="grid grid-cols-1 gap-2">
        <p className="type-note">{t("answers")}</p>
        <div className="flex flex-wrap gap-3">
          <Button
            kind={yesKind}
            className="flex-[2_1_9rem]"
            aria-label={t("yesFor", { name })}
            busy={pending === "same"}
            unavailable={unavailable}
            onClick={() => press(() => onAnswer("same"))}
          >
            {t("yes")}
          </Button>
          <Button
            kind="secondary"
            className="flex-[1_1_7rem]"
            aria-label={t("noFor", { name })}
            busy={pending === "different"}
            unavailable={unavailable}
            onClick={() => press(() => onAnswer("different"))}
          >
            {t("no")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap gap-3">
        {request.clash ? (
          // Confirm's place stays empty, so Refuse does not move or stretch into it.
          <span aria-hidden="true" className="invisible flex-[2_1_9rem]" />
        ) : (
          <Button
            kind={yesKind}
            className="flex-[2_1_9rem]"
            aria-label={t("confirmFor", { name })}
            busy={pending === "confirm"}
            unavailable={unavailable}
            onClick={() => press(() => onAnswer("confirm"))}
          >
            {t("confirm")}
          </Button>
        )}
        <Button
          kind="danger"
          className="flex-[1_1_7rem]"
          aria-label={t("refuseFor", { name })}
          aria-describedby={request.clash ? clashId : undefined}
          busy={pending === "refuse"}
          unavailable={unavailable}
          onClick={() => press(onRefuse)}
        >
          {t("refuse")}
        </Button>
      </div>
      {request.clash && (
        <p id={clashId} className="type-text-strong flex gap-2 p-3 inset-ring-2 inset-ring-danger">
          <AlertIcon className="mt-0.5" size={20} />
          {t("clash")}
        </p>
      )}
    </div>
  );
}
