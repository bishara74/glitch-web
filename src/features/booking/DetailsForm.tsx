"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button, IconButton } from "@/ui/Button";
import { BackIcon } from "@/ui/icons";
import { OfflineBar } from "@/ui/OfflineBar";
import { useOffline } from "@/ui/useOffline";
import { ContactFields, PcLogin } from "./DetailsFields";
import type { DetailsInput, DetailsResult, DetailsStart } from "./detailsTypes";
import { draftKeys } from "./draft";
import { keepHold, leaveForBack, released } from "./ownHold";
import { RefusalOffer } from "./RefusalOffer";
import { firstWayId, SignInBlock } from "./SignInBlock";
import { type Find, useBookingRequest } from "./useBookingRequest";
import { type HoldActions, useDetailsHold } from "./useDetailsHold";
import { useDetailsForm } from "./useDetailsForm";
import { useLeaveForRequest } from "./useLeaveForRequest";
import { confirmId, useSignInSheet, type SignInWays } from "./useSignInSheet";
import { type BookingChoice, keepUnanswered } from "./unanswered";
import { useRefusalLine } from "./useRefusalLine";

export interface DetailsActions extends HoldActions {
  book: (input: DetailsInput) => Promise<DetailsResult>;
  find: Find;
  /** Whether the server can be reached, asked before the request's page is opened. */
  reach?: () => Promise<boolean>;
  /** Reads the page again: somebody else is signed in than it shows. */
  refresh?: () => void;
  /** This browser only. */
  signOut?: () => Promise<{ ok: boolean }>;
}

export interface DetailsFormProps {
  start: DetailsStart;
  choice: BookingChoice;
  bookingEnabled: boolean;
  signIn: SignInWays;
  actions: DetailsActions;
  /** Staff have the request: go to its page. */
  onSent: (id: string, isEarlier: boolean, byLoad: boolean) => void;
  /** Back to the map with the same choice. */
  onBack: () => void;
}

/** "One last step" (docs/design/Main-phone.dc.html, isSignup). */
export function DetailsForm(props: DetailsFormProps) {
  const { start, choice, actions, bookingEnabled } = props;
  const t = useTranslations("details");
  const tSignup = useTranslations("details.signup");
  const tBook = useTranslations("book");
  const locale = useLocale() === "ar" ? "ar" : "en";
  const isOffline = useOffline();
  const form = useDetailsForm(start);
  const [keys] = useState(draftKeys);
  const isSent = useRef(false);
  const hold = useDetailsHold({
    choice,
    open: actions.open,
    close: actions.close,
    signedInAs: start.signedIn?.label,
    isSent,
  });
  const leaving = useLeaveForRequest<{ id: string; isEarlier: boolean }>({
    go: ({ id, isEarlier }, byLoad) => {
      // Only now: until the page is asked for, a reload can still find the request.
      keepUnanswered(null);
      props.onSent(id, isEarlier, byLoad);
    },
    reach: actions.reach,
    // The fields stayed as they were while the next page loaded. Nothing is left for later.
    gone: () => form.clear(),
    reset: () => {
      isSent.current = false;
      form.clear();
    },
  });
  const signInSheet = useSignInSheet(props.signIn, Boolean(start.signedIn));
  const { values } = form;
  const request = useBookingRequest({
    choice,
    keys,
    find: actions.find,
    book: async (input) => {
      const result = await actions.book({
        ...input,
        name: values.name,
        phone: values.phone,
        whatsapp: values.whatsapp,
        login: start.needsLogin ? { username: values.username, password: values.password } : null,
        locale,
        account: form.account,
      });
      if (!result.ok && result.reason === "invalid_details") form.refuse(result.fields);
      if (!result.ok && result.reason === "account_changed") actions.refresh?.();
      return result;
    },
    onSent: (id, isEarlier) => {
      isSent.current = true;
      keepHold(null);
      // Nothing stays for whoever picks the phone up next. The fields go when the page does.
      form.spend();
      leaving.leave({ id, isEarlier });
    },
  });

  /* "Not you?": nothing of what is on the screen is for the next person. */
  async function notYou() {
    const answer = await actions.signOut?.().catch(() => null);
    if (!answer?.ok) return;
    // The next person must not be asked to settle what this one sent. The keys go before the draft.
    request.drop();
    form.clear();
  }

  async function back(taken: string[] = []) {
    // Nothing to go back to while staff have it, and without a connection no page to go to.
    if (leaving.isLeaving) return;
    leaveForBack({ sheet: true, taken, startsAt: choice.startsAt, endsAt: choice.endsAt });
    await actions.close().catch(() => {});
    released();
    props.onBack();
  }

  const refused = request.refused ?? hold.refusal;
  const heldUp = leaving.waitingFor ? t("arrivedOffline") : null;
  const refusalLine = useRefusalLine(refused);
  const line = heldUp ?? refusalLine;
  const gone = refused?.reason === "station_taken" ? refused.stations.join() : "";
  const left = useRef(false);
  useEffect(() => {
    if (!gone || left.current) return;
    left.current = true;
    void back(gone.split(","));
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (isOffline || !bookingEnabled || leaving.isLeaving || !form.check()) return;
    hold.forget();
    void request.send();
  }

  const isSending = request.isSending || (leaving.isLeaving && !heldUp);

  return (
    <>
      <form
        onSubmit={submit}
        noValidate
        inert={leaving.isLeaving && !heldUp}
        className="details-panel cut-lg cut-edge cut-edge-faint flex flex-col overflow-y-auto"
      >
        <header className="flex h-14 flex-none items-center px-2 pt-3">
          <IconButton
            plain
            label={tSignup("back")}
            icon={<BackIcon />}
            // Without a connection there is no page to go back to.
            aria-disabled={Boolean(heldUp) || undefined}
            className="aria-disabled:cursor-default aria-disabled:text-ink-muted aria-disabled:hover:bg-transparent"
            onClick={() => void back()}
          />
        </header>
        <OfflineBar offline={isOffline}>{tBook("offline")}</OfflineBar>
        <div className="flex min-h-64 flex-1 flex-col gap-5 overflow-y-auto px-4 pt-1 pb-4">
          <div>
            <h1 className="type-headline">{tSignup("title")}</h1>
            <p className="type-body text-ink-muted">{tSignup("lead")}</p>
          </div>
          <ContactFields form={form} />
          {start.needsLogin && <PcLogin form={form} />}
          <SignInBlock
            copy={props.signIn.copy}
            whatsappEnabled={props.signIn.whatsappEnabled}
            onShow={signInSheet.show}
            signedIn={start.signedIn}
            onNotYou={actions.signOut && !isSending && !leaving.isLeaving ? notYou : undefined}
          />
        </div>
        <footer className="grid flex-none gap-3 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] shadow-[0_-1px_0_var(--color-line-quiet)]">
          <div role="status" className={line ? "grid justify-items-start gap-1" : "sr-only"}>
            {line ? (
              <p className="type-note-strong">{line}</p>
            ) : (
              isSending && <p>{t("submitting")}</p>
            )}
            {line && !heldUp && (
              <RefusalOffer
                refused={refused}
                // Opened through the hold on leaving: by a plain link it would not wait.
                onOpen={
                  refused?.reason === "arrived_earlier"
                    ? (id) => leaving.leave({ id, isEarlier: false })
                    : undefined
                }
                canSignIn={!start.signedIn}
                // Focus brings the block into view.
                onSignIn={() => document.getElementById(firstWayId)?.focus()}
              />
            )}
          </div>
          {bookingEnabled ? (
            <Button
              id={confirmId}
              type="submit"
              busy={isSending}
              unavailable={
                heldUp ? t("waitingForInternet") : isOffline ? t("needInternet") : undefined
              }
              className="w-full"
            >
              {isSending ? t("submitting") : tSignup("confirm")}
            </Button>
          ) : (
            <p className="type-note-strong">{tBook("off")}</p>
          )}
        </footer>
      </form>
      {/* Outside what is held still, so that it is still heard. */}
      <p role="status" className="sr-only">
        {heldUp}
      </p>
      {!start.signedIn && signInSheet.element}
    </>
  );
}
