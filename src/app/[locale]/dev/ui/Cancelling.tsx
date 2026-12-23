"use client";

import { type RefObject, useRef, useState } from "react";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { Sheet } from "@/ui/Sheet";
import type { Copy } from "./copy";

interface QuestionProps {
  text: Copy;
  /** The booking to cancel, or null while nothing is asked. */
  booking: string | null;
  returnTo?: RefObject<HTMLElement | null>;
  onKeep: () => void;
  onCancel: () => void;
}

function CancelQuestion({ text, booking, returnTo, onKeep, onCancel }: QuestionProps) {
  return (
    <Dialog
      open={booking !== null}
      onClose={onKeep}
      returnTo={returnTo}
      title={text.dialog.title}
      actions={
        <>
          <Button kind="secondary" onClick={onKeep}>
            {text.dialog.keep}
          </Button>
          <Button kind="danger" onClick={onCancel}>
            {`${text.cancelling.cancel} ${booking ?? ""}`}
          </Button>
        </>
      }
    >
      {text.cancelling.body}
    </Dialog>
  );
}

/** The answer closes the question and the sheet under it, in one go. */
export function CancelInSheet({ text }: { text: Copy }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const booking = "4822";
  return (
    <>
      <Button kind="secondary" onClick={() => setOpen(true)}>
        {`${text.cancelling.details} ${booking}`}
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={`${text.cancelling.booking} ${booking}`}
        closeLabel={text.button.back}
        footer={
          <Button kind="danger" onClick={() => setAsking(true)}>
            {`${text.cancelling.cancel} ${booking}`}
          </Button>
        }
      >
        <p className="type-body">{text.sheet.day}</p>
      </Sheet>
      <CancelQuestion
        text={text}
        booking={asking ? booking : null}
        onKeep={() => setAsking(false)}
        onCancel={() => {
          setAsking(false);
          setOpen(false);
        }}
      />
    </>
  );
}

/** The answer removes the button that asked, so the focus goes to the list. */
export function CancelInList({ text }: { text: Copy }) {
  const [bookings, setBookings] = useState(["4823", "4824"]);
  const [asking, setAsking] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  return (
    <>
      <div
        ref={list}
        role="group"
        aria-label={text.cancelling.list}
        tabIndex={-1}
        className="flex min-h-13 flex-wrap gap-3"
      >
        {bookings.map((booking) => (
          <Button key={booking} kind="danger" onClick={() => setAsking(booking)}>
            {`${text.cancelling.cancel} ${booking}`}
          </Button>
        ))}
      </div>
      <CancelQuestion
        text={text}
        booking={asking}
        returnTo={list}
        onKeep={() => setAsking(null)}
        onCancel={() => {
          setBookings(bookings.filter((booking) => booking !== asking));
          setAsking(null);
        }}
      />
    </>
  );
}
