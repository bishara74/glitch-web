"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { decideRequest } from "./requestActions";
import type { RequestsData } from "./requests";
import { RequestsScreen } from "./RequestsScreen";
import type { MessageWords } from "./whatsapp";

const decide = (form: FormData) => decideRequest(null, form);

type Props = { data: RequestsData | null; words: MessageWords };

export function LiveRequests({ data, words }: Props) {
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  return <RequestsScreen data={data} decide={decide} refresh={refresh} words={words} />;
}
