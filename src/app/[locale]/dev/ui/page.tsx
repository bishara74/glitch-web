import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import type { ReactNode } from "react";
import { CutCard } from "@/ui/CutCard";
import { PageFrame } from "@/ui/PageFrame";
import { Loading, Skeleton } from "@/ui/Skeleton";
import { Buttons } from "./Buttons";
import { Duration, Filters, PickedStations, Times } from "./Choices";
import { closedOnLiveSite, isLiveSite } from "../closedOnLiveSite";
import { copy } from "./copy";
import { Fields, LoginCard } from "./Fields";
import { Layers } from "./Layers";
import { Offline } from "./Offline";

export function generateMetadata(): Metadata {
  return isLiveSite() ? {} : { title: "GLITCH interface pieces" };
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} data-piece={id} className="min-w-0">
      <h2 id={id} className="type-title mb-4">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The shape of one row in "My bookings". */
function LoadingBooking() {
  return (
    <CutCard className="grid gap-3">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-4 w-32" />
      <div className="mt-1 flex gap-2">
        <Skeleton className="size-12" />
        <Skeleton className="size-12" />
        <Skeleton className="size-12" />
      </div>
    </CutCard>
  );
}

export default async function PiecesPage() {
  closedOnLiveSite();
  const text = copy[await getLocale()];
  const { map } = await getMessages();
  return (
    <PageFrame>
      <main className="pt-4 pb-12">
        <h1 className="type-hero text-balance">{text.title}</h1>
        <p className="mt-2 max-w-[60ch] text-ink-muted">{text.intro}</p>
        <div className="mt-12 grid items-start gap-x-16 gap-y-14 lg:grid-cols-2">
          <Section id="button" title={text.sections.button}>
            <Buttons text={text.button} />
          </Section>
          <div className="grid min-w-0 gap-14">
            <Section id="segmented" title={text.sections.segmented}>
              <NextIntlClientProvider messages={{ map }}>
                <Filters />
              </NextIntlClientProvider>
            </Section>
            <Section id="stepper" title={text.sections.stepper}>
              <Duration text={text.stepper} />
            </Section>
          </div>
          <Section id="chip" title={text.sections.chip}>
            <div className="grid gap-6">
              <Times text={text.chip} />
              <PickedStations text={text.chip} />
            </div>
          </Section>
          <Section id="layers" title={text.sections.layers}>
            <Layers text={text} />
          </Section>
          <Section id="field" title={text.sections.field}>
            <Fields text={text.field} />
          </Section>
          <Section id="card" title={text.sections.card}>
            <LoginCard text={text.field} />
          </Section>
          <Section id="skeleton" title={text.sections.skeleton}>
            <Loading label={text.skeleton}>
              <LoadingBooking />
            </Loading>
          </Section>
          <Section id="offline" title={text.sections.offline}>
            <Offline text={text.offline} />
          </Section>
        </div>
      </main>
    </PageFrame>
  );
}
