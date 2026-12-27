"use client";

import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef, type MouseEvent } from "react";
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
  /** Reads words out to a screen reader. */
  onSay: (words: string) => void;
};

/** How long pointer presses are ignored after the buttons came to mean something else. */
const settleMs = 700;

export function RequestAnswers(props: AnswerProps) {
  const { request, main, offline, pending, onAnswer, onRefuse, onSay } = props;
  const t = useTranslations("requestsPage");
  const clashId = useId();
  const unavailable = offline ? t("offlineShort") : undefined;
  const name = request.customerName;
  const yesKind = main ? "main" : "secondary";

  // A refresh can change what a button here does just as a thumb comes down on it.
  const meaning = request.lookalike ?? (request.clash ? "clash" : "free");
  const seen = useRef(meaning);
  const changedAt = useRef(-settleMs);
  useLayoutEffect(() => {
    if (seen.current === meaning) return;
    seen.current = meaning;
    changedAt.current = performance.now();
  }, [meaning]);
  const focused = useRef<{ button: EventTarget; meaning: string } | null>(null);
  const settled = () => performance.now() - changedAt.current >= settleMs;
  // What a button means: the same words can be about another ggLeap booking.
  const remember = ({ currentTarget }: { currentTarget: HTMLElement }) => {
    focused.current = { button: currentTarget, meaning: currentTarget.dataset.meant ?? "" };
  };
  const press = (event: MouseEvent, meant: string, label: string, act: () => void) => {
    // A pointer counts its clicks. Enter and a screen reader count none, and are never dropped
    // in silence: they act, or they are told what the button does now.
    if (event.detail > 0) {
      if (settled()) act();
      return;
    }
    const button = event.currentTarget;
    const before = focused.current?.button === button ? focused.current.meaning : null;
    const changed = before !== null ? before !== meant : meant !== "refuse" && !settled();
    focused.current = { button, meaning: meant };
    if (changed) onSay(t("buttonChanged", { label }));
    else act();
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
            data-meant={meaning}
            onFocus={remember}
            busy={pending === "same"}
            unavailable={unavailable}
            onClick={(event) =>
              press(event, meaning, t("yesFor", { name }), () => onAnswer("same"))
            }
          >
            {t("yes")}
          </Button>
          <Button
            kind="secondary"
            className="flex-[1_1_7rem]"
            aria-label={t("noFor", { name })}
            data-meant={meaning}
            onFocus={remember}
            busy={pending === "different"}
            unavailable={unavailable}
            onClick={(event) =>
              press(event, meaning, t("noFor", { name }), () => onAnswer("different"))
            }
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
          // It is as big as Confirm, so Refuse stays put also where the two are stacked.
          <div aria-hidden="true" className="invisible grid flex-[2_1_9rem]">
            <Button kind={yesKind} tabIndex={-1} unavailable={unavailable}>
              {t("confirm")}
            </Button>
          </div>
        ) : (
          <Button
            kind={yesKind}
            className="flex-[2_1_9rem]"
            aria-label={t("confirmFor", { name })}
            data-meant="confirm"
            onFocus={remember}
            busy={pending === "confirm"}
            unavailable={unavailable}
            onClick={(event) =>
              press(event, "confirm", t("confirmFor", { name }), () => onAnswer("confirm"))
            }
          >
            {t("confirm")}
          </Button>
        )}
        <Button
          kind="danger"
          className="flex-[1_1_7rem]"
          aria-label={t("refuseFor", { name })}
          data-meant="refuse"
          onFocus={remember}
          aria-describedby={request.clash ? clashId : undefined}
          busy={pending === "refuse"}
          unavailable={unavailable}
          onClick={(event) => press(event, "refuse", t("refuseFor", { name }), onRefuse)}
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
