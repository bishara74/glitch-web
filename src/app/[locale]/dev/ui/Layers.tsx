"use client";

import { useState } from "react";
import { leftToRight } from "@/i18n/format";
import { Button } from "@/ui/Button";
import { StationChip } from "@/ui/Chip";
import { Dialog } from "@/ui/Dialog";
import { Field } from "@/ui/Field";
import { Sheet } from "@/ui/Sheet";
import { CancelInList, CancelInSheet } from "./Cancelling";
import { Duration, Times } from "./Choices";
import type { Copy } from "./copy";

/** The booking sheet of the canvas, to compare the two. Its field is there for the keyboard. */
function ExampleSheet({ text, open, close }: { text: Copy; open: boolean; close: () => void }) {
  const { sheet } = text;
  return (
    <Sheet
      open={open}
      onClose={close}
      title={sheet.title}
      closeLabel={text.button.quiet}
      footer={
        <>
          <div className="flex flex-wrap items-end justify-between gap-x-3">
            <p className="type-text-strong">{sheet.price}</p>
            <p className="type-price">{sheet.perPerson}</p>
          </div>
          <Button onClick={close}>{sheet.book}</Button>
        </>
      }
    >
      <div className="grid gap-2.5">
        <p className="type-note-strong text-ink-muted">
          {sheet.zone}
          <span className="text-ink"> · {sheet.hourly}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          {["20", "21", "22"].map((number) => (
            <StationChip key={number} number={number} />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 bg-surface-raised px-3.5 py-3">
        <p className="type-text-strong">{sheet.day}</p>
        <Button kind="quiet" onClick={close} className="type-link-sm">
          {sheet.changeDay}
        </Button>
      </div>
      <Times text={text.chip} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="type-text-strong">{text.stepper.label}</p>
          <p className="type-helper text-ink-muted">{leftToRight("20:00–22:00")}</p>
        </div>
        <Duration text={text.stepper} />
      </div>
      <Field label={text.field.name} placeholder={text.field.nameExample} autoComplete="off" />
      <p className="type-note text-ink-muted">{sheet.note}</p>
    </Sheet>
  );
}

export function Layers({ text }: { text: Copy }) {
  const [open, setOpen] = useState<"sheet" | "dialog" | null>(null);
  const close = () => setOpen(null);
  return (
    <div className="flex flex-wrap gap-3">
      <Button kind="secondary" onClick={() => setOpen("sheet")}>
        {text.sheet.open}
      </Button>
      <Button kind="secondary" onClick={() => setOpen("dialog")}>
        {text.dialog.open}
      </Button>
      <CancelInSheet text={text} />
      <CancelInList text={text} />
      <ExampleSheet text={text} open={open === "sheet"} close={close} />
      <Dialog
        open={open === "dialog"}
        onClose={close}
        title={text.dialog.title}
        actions={
          <>
            <Button kind="secondary" onClick={close}>
              {text.dialog.keep}
            </Button>
            <Button kind="danger" onClick={close}>
              {text.dialog.cancel}
            </Button>
          </>
        }
      >
        {text.dialog.body}
      </Dialog>
    </div>
  );
}
