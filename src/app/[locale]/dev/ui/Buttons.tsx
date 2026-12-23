"use client";

import { useRef, useState } from "react";
import { Button, ButtonLink, IconButton } from "@/ui/Button";
import { AccountIcon, BackIcon } from "@/ui/icons";
import type { Copy } from "./copy";

/** Takes two seconds, like a slow booking. The count shows that a second press sends nothing. */
function BusyButton({ text }: { text: Copy["button"] }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const timer = useRef<number>(undefined);
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button
        busy={busy}
        onClick={() => {
          setBusy(true);
          setSent(sent + 1);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setBusy(false), 2000);
        }}
      >
        {text.busy}
      </Button>
      <span role="status" className="type-note text-ink-muted">
        {text.presses.replace("{n}", String(sent))}
      </span>
    </div>
  );
}

export function Buttons({ text }: { text: Copy["button"] }) {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button>{text.main}</Button>
        <Button busy>{text.working}</Button>
        <Button unavailable={text.pickFirst}>{text.main}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button kind="secondary">{text.secondary}</Button>
        <Button kind="secondary" busy>
          {text.working}
        </Button>
        <Button kind="secondary" unavailable={text.offline}>
          {text.secondary}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button kind="danger">{text.danger}</Button>
        <Button kind="danger" busy>
          {text.cancelling}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <ButtonLink href="/" kind="secondary">
          {text.link}
        </ButtonLink>
        <Button kind="quiet">{text.quiet}</Button>
        <IconButton label={text.back} icon={<BackIcon />} plain />
        <IconButton label={text.account} icon={<AccountIcon />} />
      </div>
      <BusyButton text={text} />
    </div>
  );
}
