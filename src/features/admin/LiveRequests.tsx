"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { decideRequest } from "./requestActions";
import type { RequestsData } from "./requests";
import { RequestsScreen } from "./RequestsScreen";

const decide = (form: FormData) => decideRequest(null, form);

export function LiveRequests({ data }: { data: RequestsData | null }) {
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  return <RequestsScreen data={data} decide={decide} refresh={refresh} />;
}
