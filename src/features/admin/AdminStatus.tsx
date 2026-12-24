"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { liveIsStale } from "@/lib/time";
import { Button } from "@/ui/Button";
import { OfflineBar } from "@/ui/OfflineBar";
import { useOffline } from "@/ui/useOffline";

export function AdminStatus({
  liveAt,
  asOf,
  lastSync,
  labels,
}: {
  liveAt: string | null;
  asOf: string;
  lastSync: string;
  labels: { stale: string; fresh: string; offline: string; refresh: string };
}) {
  const router = useRouter();
  const offline = useOffline();
  const [clock, setClock] = useState({ asOf, elapsedMs: 0 });
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(
      () => setClock({ asOf, elapsedMs: performance.now() - start }),
      15_000,
    );
    return () => window.clearInterval(timer);
  }, [asOf]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      // A failed refresh can replace the admin page. Keep the owner's unfinished edit until the
      // sheet closes, then resume polling; saves still check the original row version on the server.
      if (
        document.visibilityState === "visible" &&
        navigator.onLine &&
        !document.querySelector("dialog[open]")
      ) {
        router.refresh();
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [router]);
  // A staff device's wall clock can be wrong; measure elapsed time from the server's reading.
  const stale = liveIsStale(liveAt, new Date(asOf), clock.asOf === asOf ? clock.elapsedMs : 0);

  return (
    <div className="grid gap-2">
      <OfflineBar offline={offline}>{labels.offline}</OfflineBar>
      <div
        className={`flex flex-wrap items-center justify-between gap-3 border-s-2 bg-surface-raised p-3 ${stale ? "border-danger" : "border-line"}`}
      >
        <div role="status" className="min-w-0">
          <p className="type-text-strong">{stale ? labels.stale : labels.fresh}</p>
          <p className="type-note text-ink-muted">{lastSync}</p>
        </div>
        <RefreshButton label={labels.refresh} offlineLabel={labels.offline} />
      </div>
    </div>
  );
}

export function RefreshButton({ label, offlineLabel }: { label: string; offlineLabel: string }) {
  const router = useRouter();
  const offline = useOffline();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      kind="secondary"
      busy={pending}
      unavailable={offline ? offlineLabel : undefined}
      onClick={() => startTransition(() => router.refresh())}
    >
      {label}
    </Button>
  );
}
