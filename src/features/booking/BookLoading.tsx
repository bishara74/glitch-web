import type { ReactNode } from "react";
import { Loading, Skeleton } from "@/ui/Skeleton";

/** Blocks in the shape of the screen, under the title that is already there. */
export function BookLoading({ heading, label }: { heading: ReactNode; label: string }) {
  return (
    <>
      {heading}
      <Loading label={label}>
        <div className="flex gap-2 pt-3">
          <Skeleton className="h-13 flex-[1.45]" />
          <Skeleton className="h-13 flex-1" />
        </div>
      </Loading>
      <div className="flex min-h-70 grow basis-0 flex-col py-2 sm:min-h-135">
        <Skeleton className="grow" />
      </div>
      <Skeleton className="-mx-(--margin) h-33 max-w-none!" />
    </>
  );
}
