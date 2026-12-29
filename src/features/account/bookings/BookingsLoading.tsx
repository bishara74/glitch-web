import { Loading, Skeleton } from "@/ui/Skeleton";

/** Blocks where the title, the filter and the cards are coming. */
export function BookingsLoading({ label }: { label: string }) {
  return (
    <main className="mx-auto flex w-full max-w-97.5 grow flex-col pt-4 pb-4 lg:pt-2">
      <Loading label={label}>
        <div className="grid gap-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-13 w-full" />
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      </Loading>
    </main>
  );
}
