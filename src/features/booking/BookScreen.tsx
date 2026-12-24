import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { PageFrame } from "@/ui/PageFrame";
import { BookLoading } from "./BookLoading";

/**
 * The booking page around whatever feeds it: the header, the title, the words the browser needs
 * and the blocks shown until the content is there.
 */
export async function BookScreen({ content }: { content: (heading: ReactNode) => ReactNode }) {
  const [t, messages] = await Promise.all([getTranslations("book"), getMessages()]);
  const { map, book, days, counts, price, details } = messages;
  const heading = (
    <div className="pt-1.5 lg:pt-0">
      <h1 className="type-headline lg:type-hero">{t("title")}</h1>
      <p className="type-note text-ink-muted lg:hidden">{t("introPhone")}</p>
      <p className="type-text mt-2 max-w-[52ch] text-ink-muted max-lg:hidden">
        {t("introDesktop")}
      </p>
    </div>
  );
  return (
    <PageFrame>
      <main className="flex grow flex-col">
        <NextIntlClientProvider messages={{ map, book, days, counts, price, details }}>
          <Suspense fallback={<BookLoading heading={heading} label={t("loading")} />}>
            {content(heading)}
          </Suspense>
        </NextIntlClientProvider>
      </main>
    </PageFrame>
  );
}
