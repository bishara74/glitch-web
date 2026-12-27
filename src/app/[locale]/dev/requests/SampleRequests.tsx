"use client";

import type { DecisionResult } from "@/features/admin/decision-result";
import type { RequestsData } from "@/features/admin/requests";
import { RequestsScreen } from "@/features/admin/RequestsScreen";

const suits: Record<string, DecisionResult> = {
  confirm: "confirmed",
  refuse: "refused",
  same: "confirmed",
  different: "noted",
};

/** The screen with no server: a press waits a moment, as the real one does, and answers. */
export function SampleRequests({
  data,
  answer,
}: {
  data: RequestsData | null;
  answer?: DecisionResult;
}) {
  async function decide(form: FormData) {
    await new Promise((done) => setTimeout(done, 400));
    return answer ?? suits[String(form.get("decision"))] ?? "invalid";
  }
  return <RequestsScreen data={data} decide={decide} />;
}
