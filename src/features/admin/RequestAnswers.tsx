"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";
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

export function RequestAnswers(props: AnswerProps) {
  const { request, main, offline, pending, onAnswer, onRefuse } = props;
  const t = useTranslations("requestsPage");
  const clashId = useId();
  const unavailable = offline ? t("offlineShort") : undefined;
  const name = request.customerName;
  const yesKind = main ? "main" : "secondary";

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
            onClick={() => onAnswer("same")}
          >
            {t("yes")}
          </Button>
          <Button
            kind="secondary"
            className="flex-[1_1_7rem]"
            aria-label={t("noFor", { name })}
            busy={pending === "different"}
            unavailable={unavailable}
            onClick={() => onAnswer("different")}
          >
            {t("no")}
          </Button>
        </div>
      </div>
    );
  }

  const refuse = (
    <Button
      kind="danger"
      className="flex-[1_1_7rem]"
      aria-label={t("refuseFor", { name })}
      aria-describedby={request.clash ? clashId : undefined}
      busy={pending === "refuse"}
      unavailable={unavailable}
      onClick={onRefuse}
    >
      {t("refuse")}
    </Button>
  );
  if (request.clash) {
    return (
      <div className="grid grid-cols-1 gap-3">
        <p id={clashId} className="type-text-strong flex gap-2 p-3 inset-ring-2 inset-ring-danger">
          <AlertIcon className="mt-0.5" size={20} />
          {t("clash")}
        </p>
        <div className="flex">{refuse}</div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        kind={yesKind}
        className="flex-[2_1_9rem]"
        aria-label={t("confirmFor", { name })}
        busy={pending === "confirm"}
        unavailable={unavailable}
        onClick={() => onAnswer("confirm")}
      >
        {t("confirm")}
      </Button>
      {refuse}
    </div>
  );
}
