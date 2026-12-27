import { unstable_rethrow } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { paymentFor } from "@/features/booking/payment";
import { RequestLoading } from "@/features/booking/RequestLoading";
import { RequestScreen } from "@/features/booking/RequestScreen";
import { customerRequest } from "@/server/booking/customer-request";
import { readMapSnapshot } from "@/server/map/readSnapshot";
import { SiteHeader } from "@/ui/SiteHeader";

/** How one request stands, where Book leads. */
export default async function BookDonePage({ params }: { params: Promise<{ id: string }> }) {
  const [t, { requestPage, details }] = await Promise.all([
    getTranslations("requestPage"),
    getMessages(),
  ]);
  return (
    <div className="mx-auto flex min-h-dvh max-w-340 flex-col page-room">
      <NextIntlClientProvider messages={{ requestPage, details }}>
        <Suspense fallback={<RequestLoading label={t("loading")} />}>
          <Request params={params} />
        </Suspense>
      </NextIntlClientProvider>
    </div>
  );
}

/** For the price and the center's clock. The page can do without both. */
async function readSnapshotOrNull() {
  try {
    return await readMapSnapshot();
  } catch (error) {
    unstable_rethrow(error);
    return null; // readMapSnapshot has logged it.
  }
}

async function Request({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const answer = await customerRequest(id);
  const snapshot = answer.status === "ready" ? await readSnapshotOrNull() : null;
  return (
    <RequestScreen
      // Another request is another screen, with nothing kept from this one.
      key={id}
      answer={answer}
      payment={
        answer.status === "ready" && snapshot ? paymentFor(answer.request, snapshot.prices) : null
      }
      utcOffsetMinutes={snapshot?.schedule.utcOffsetMinutes ?? null}
      header={<SiteHeader />}
    />
  );
}
