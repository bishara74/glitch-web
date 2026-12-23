import type { ReactNode } from "react";

/** One block in the size of what is coming: `<Skeleton className="h-6 w-40" />`. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`skeleton block max-w-full ${className}`} />;
}

/** Holds the blocks and tells screen readers once that something is loading. */
export function Loading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
