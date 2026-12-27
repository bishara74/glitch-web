import { Loading, Skeleton } from "@/ui/Skeleton";

/** Blocks where the title, the time, the stations and the button are coming. */
export function RequestLoading({ label }: { label: string }) {
  return (
    <main className="mx-auto flex w-full max-w-97.5 grow flex-col pt-18 pb-4 lg:pt-7">
      <Loading label={label}>
        <div className="grid gap-7">
          <Skeleton className="size-16" />
          <Skeleton className="h-13 w-64" />
          <Skeleton className="h-13 w-full" />
          <Skeleton className="size-22" />
          <Skeleton className="h-24 w-full" />
        </div>
      </Loading>
    </main>
  );
}
