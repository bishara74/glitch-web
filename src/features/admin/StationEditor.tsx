"use client";

import { useActionState, useRef, useState, type FormEvent } from "react";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { Sheet } from "@/ui/Sheet";
import { useOffline } from "@/ui/useOffline";
import { saveStation } from "./actions";
import type { AdminDevice, AdminStation } from "./inventory";
import type { StationActionResult } from "./station-action-result";

export type EditorLabels = {
  device: string;
  active: string;
  unlinked: string;
  missing: string;
  close: string;
  save: string;
  confirm: string;
  cancel: string;
  offline: string;
  results: Record<Exclude<StationActionResult, "initial">, string>;
};

export function StationEditor({
  station,
  choices,
  linked,
  title,
  confirmTitle,
  confirmBody,
  labels,
  onClose,
}: {
  station: AdminStation;
  choices: AdminDevice[];
  linked: AdminDevice | undefined;
  title: string;
  confirmTitle: string;
  confirmBody: string;
  labels: EditorLabels;
  onClose: () => void;
}) {
  // The form retains the version from when it was opened, even if the list refreshes underneath it.
  const [original] = useState(station);
  const [originalChoices] = useState(choices);
  const [originalLinked] = useState(linked);
  const [uuid, setUuid] = useState(original.ggleap_device_uuid ?? "");
  const [active, setActive] = useState(original.active);
  const [result, action, pending] = useActionState(saveStation, "initial");
  const [confirming, setConfirming] = useState(false);
  const confirmed = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const offline = useOffline();
  const destructive =
    Boolean(original.ggleap_device_uuid && uuid !== original.ggleap_device_uuid) ||
    (original.active && !active);
  const finished =
    result === "saved" ||
    result === "changed" ||
    result === "taken" ||
    result === "incompatible" ||
    result === "forbidden";

  function submit(event: FormEvent<HTMLFormElement>) {
    if (offline || finished || pending) {
      event.preventDefault();
      return;
    }
    if (destructive && !confirmed.current) {
      event.preventDefault();
      setConfirming(true);
    }
    confirmed.current = false;
  }

  return (
    <Sheet open onClose={onClose} title={title} closeLabel={labels.close}>
      <form ref={formRef} action={action} onSubmit={submit} className="grid gap-4">
        <input type="hidden" name="stationId" value={original.id} />
        <input type="hidden" name="expectedUpdatedAt" value={original.updated_at} />
        <input type="hidden" name="active" value={String(active)} />
        <fieldset disabled={offline || finished || pending} className="grid gap-4">
          <label className="grid gap-1.5 type-label">
            {labels.device}
            <select
              name="deviceUuid"
              value={uuid}
              onChange={(event) => setUuid(event.currentTarget.value)}
              className="edge min-h-13 w-full bg-bg px-3 type-input inset-ring inset-ring-line disabled:opacity-60"
            >
              <option value="">{labels.unlinked}</option>
              {original.ggleap_device_uuid && (
                <option value={original.ggleap_device_uuid}>
                  {originalLinked?.name ?? labels.missing}
                </option>
              )}
              {originalChoices
                .filter((device) => device.uuid !== original.ggleap_device_uuid)
                .map((device) => (
                  <option key={device.uuid} value={device.uuid}>
                    {device.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="flex min-h-11 items-center gap-3 type-label">
            <input
              type="checkbox"
              checked={active}
              onChange={(event) => setActive(event.currentTarget.checked)}
              className="size-6 accent-ink"
            />
            {labels.active}
          </label>
        </fieldset>
        <div aria-live="polite">
          {result !== "initial" && (
            <p
              role="status"
              className={
                result === "saved" ? "type-note" : "type-note border-s-2 border-danger ps-3"
              }
            >
              {labels.results[result]}
            </p>
          )}
        </div>
        {finished ? (
          <Button kind="secondary" onClick={onClose}>
            {labels.close}
          </Button>
        ) : (
          <Button
            type="submit"
            kind={destructive ? "danger" : "main"}
            busy={pending}
            unavailable={offline ? labels.offline : undefined}
          >
            {labels.save}
          </Button>
        )}
      </form>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={confirmTitle}
        actions={
          <>
            <Button kind="secondary" onClick={() => setConfirming(false)}>
              {labels.cancel}
            </Button>
            <Button
              kind="danger"
              unavailable={offline ? labels.offline : undefined}
              onClick={() => {
                confirmed.current = true;
                setConfirming(false);
                formRef.current?.requestSubmit();
              }}
            >
              {labels.confirm}
            </Button>
          </>
        }
      >
        {confirmBody}
      </Dialog>
    </Sheet>
  );
}
