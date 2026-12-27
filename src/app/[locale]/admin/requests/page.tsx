import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { Suspense } from "react";
import { AdminAccess, AdminLoading, AdminShell } from "@/features/admin/AdminFrame";
import { LiveRequests } from "@/features/admin/LiveRequests";
import { requestsPageData } from "@/features/admin/requests";

async function Requests() {
  const [result, { admin, requestsPage, days, counts }] = await Promise.all([
    requestsPageData(),
    getMessages(),
  ]);
  if (result.status === "denied")
    return <AdminAccess active="requests" signedIn={result.signedIn} />;
  // The same tree when the data could not be read, so what is on screen stays.
  return (
    <AdminShell active="requests">
      <NextIntlClientProvider messages={{ admin, requestsPage, days, counts }}>
        <LiveRequests data={result.status === "ready" ? result.data : null} />
      </NextIntlClientProvider>
    </AdminShell>
  );
}

export default function RequestsPage() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Requests />
    </Suspense>
  );
}
