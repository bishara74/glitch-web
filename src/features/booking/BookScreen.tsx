import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { PageFrame } from "@/ui/PageFrame";
import { BookLoading } from "./BookLoading";

/**
 * The booking page around whatever feeds it: the header, the title, the words the browser needs
 * and the blocks shown until the content is there. A wide screen keeps it to one column.
 */
export async function BookScreen({ content }: { content: (heading: ReactNode) => ReactNode }) {
  const [t, messages] = await Promise.all([getTranslations("book"), getMessages()]);
  const { map, book, days, counts, price, details } = messages;
  const heading = (
    <div className="pt-1.5">
      <h1 className="type-headline">{t("title")}</h1>
      <p className="type-note text-ink-muted">{t("introPhone")}</p>
    </div>
  );
  return (
    <PageFrame>
      <main className="flex grow flex-col lg:mx-auto lg:w-full lg:max-w-178">
        <NextIntlClientProvider
          messages={{ map, book, days, counts, price, details: { pickFirst: details.pickFirst } }}
        >
          <Suspense fallback={<BookLoading heading={heading} label={t("loading")} />}>
            {content(heading)}
          </Suspense>
        </NextIntlClientProvider>
      </main>
    </PageFrame>
  );
}
