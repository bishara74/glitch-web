import type { ReactNode } from "react";
import { Loading, Skeleton } from "@/ui/Skeleton";

/** Blocks in the shape of the screen, under the title that is already there. */
export function BookLoading({ heading, label }: { heading: ReactNode; label: string }) {
  return (
    <div className="contents lg:flex lg:flex-wrap lg:items-start lg:gap-8 lg:pb-12">
      <div className="contents lg:flex lg:min-w-0 lg:flex-[999_1_560px] lg:flex-col lg:gap-4">
        {heading}
        <Loading label={label}>
          <div className="flex gap-2 pt-3 lg:w-135 lg:max-w-full lg:pt-1">
            <Skeleton className="h-13 flex-[1.45]" />
            <Skeleton className="h-13 flex-1" />
          </div>
        </Loading>
        <div className="flex min-h-70 grow basis-0 flex-col py-2 sm:min-h-135 lg:h-151 lg:w-178 lg:max-w-full lg:grow-0 lg:basis-auto lg:py-0">
          <Skeleton className="grow" />
        </div>
      </div>
      <Skeleton className="-mx-(--margin) h-33 max-w-none! lg:hidden" />
      <Skeleton className="h-135 max-lg:hidden lg:max-w-105! lg:flex-[1_1_340px]" />
    </div>
  );
}
