import { Suspense } from "react";
import { AdminAccess, AdminFrame, AdminLoading } from "@/features/admin/AdminFrame";
import { healthPageData } from "@/features/admin/data";
import { HealthTables } from "@/features/admin/HealthTables";

async function HealthScreen() {
  const result = await healthPageData();
  if (result.status !== "ready")
    return (
      <AdminAccess
        active="health"
        signedIn={result.status === "denied" && result.signedIn}
        unavailable={result.status === "unavailable"}
      />
    );
  return (
    <AdminFrame active="health" {...result.data}>
      <HealthTables data={result.data} />
    </AdminFrame>
  );
}

export default function HealthPage() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <HealthScreen />
    </Suspense>
  );
}
