import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { isLocale } from "@/i18n/locales";
import { BrandPlate } from "./BrandPlate";
import { CanvasType } from "./CanvasType";
import { closedOnLiveSite, isLiveSite } from "../closedOnLiveSite";
import { copy } from "./copy";
import { RoleColours } from "./RoleColours";
import { Cuts, Shadows, Spacing } from "./Shapes";
import { Stations } from "./Stations";
import { TypeSpecimens } from "./TypeSpecimens";

export function generateMetadata(): Metadata {
  return isLiveSite() ? {} : { title: "GLITCH design tokens" };
}

function Section(props: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={props.id} className="min-w-0">
      <h2 id={props.id} className="type-title scroll-mt-6">
        {props.title}
      </h2>
      {props.note && <p className="mt-1 max-w-[60ch] text-ink-muted">{props.note}</p>}
      <div className="mt-6">{props.children}</div>
    </section>
  );
}

export default async function TokensPage({ params }: { params: Promise<{ locale: string }> }) {
  closedOnLiveSite();
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const text = copy[locale];
  const other = locale === "ar" ? "en" : "ar";

  return (
    <div className="mx-auto max-w-340 px-4 pb-12 lg:px-8">
      <header className="flex items-center justify-between py-3">
        <p lang="en" dir="ltr" className="type-title">
          GLITCH
        </p>
        <a
          href={`/${other}/dev/tokens`}
          lang={other}
          aria-label={text.switchAria}
          className="grid min-h-11 min-w-11 place-items-center px-3 font-semibold inset-ring inset-ring-line"
        >
          {text.switchLabel}
        </a>
      </header>
      <main className="grid gap-16">
        <BrandPlate text={text} />
        <Section id="colours" title={text.colours} note={text.coloursNote}>
          <RoleColours text={text} />
        </Section>
        <Section id="type" title={text.type} note={text.typeNote}>
          <TypeSpecimens text={text} />
        </Section>
        <Section id="canvas-type" title={text.canvasType} note={text.canvasNote}>
          <CanvasType locale={locale} />
        </Section>
        <Section id="stations" title={text.stations} note={text.stationsNote}>
          <Stations text={text} />
        </Section>
        <div className="grid gap-x-8 gap-y-16 lg:grid-cols-3">
          <Section id="spacing" title={text.spacing}>
            <Spacing text={text} />
          </Section>
          <Section id="cuts" title={text.cuts} note={text.cutsNote}>
            <Cuts text={text} />
          </Section>
          <Section id="shadows" title={text.shadows}>
            <Shadows text={text} />
          </Section>
        </div>
      </main>
    </div>
  );
}
