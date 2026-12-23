import type { ReactNode } from "react";
import { SiteHeader } from "./SiteHeader";

/** The page's width, side margins and header. */
export function PageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-340 flex-col px-4 lg:px-8">
      <SiteHeader />
      {children}
    </div>
  );
}
