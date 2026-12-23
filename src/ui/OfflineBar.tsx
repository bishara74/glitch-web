import type { ReactNode } from "react";
import { OfflineIcon } from "./icons";

/**
 * Under the header while there is no connection. Keep it mounted: the empty region is what makes
 * a screen reader announce the message when it comes. `useOffline` supplies the state.
 */
export function OfflineBar({ offline, children }: { offline: boolean; children: ReactNode }) {
  return (
    <div role="status">
      {offline && (
        <p className="type-note flex items-center gap-3 bg-surface-raised px-4 py-2.5 font-medium lg:px-8">
          <OfflineIcon size={20} />
          <span className="min-w-0">{children}</span>
        </p>
      )}
    </div>
  );
}
