"use client";

import { useState } from "react";
import { Button } from "@/ui/Button";
import { OfflineBar } from "@/ui/OfflineBar";
import { useOffline } from "@/ui/useOffline";
import type { Copy } from "./copy";

export function Offline({ text }: { text: Copy["offline"] }) {
  const reallyOffline = useOffline();
  const [shown, setShown] = useState(true);
  return (
    <div className="grid justify-items-start gap-4">
      <Button kind="quiet" aria-pressed={shown} onClick={() => setShown(!shown)}>
        {text.toggle}
      </Button>
      <div className="min-h-11 w-full">
        <OfflineBar offline={shown || reallyOffline}>{text.text}</OfflineBar>
      </div>
    </div>
  );
}
