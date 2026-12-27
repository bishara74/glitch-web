"use client";

import { useState } from "react";
import type { DecisionResult } from "@/features/admin/decision-result";
import type { DecidedRequest, RequestsData } from "@/features/admin/requests";
import { RequestsScreen } from "@/features/admin/RequestsScreen";
import type { MessageWords } from "@/features/admin/whatsapp";

const suits: Record<string, DecisionResult> = {
  confirm: "confirmed",
  refuse: "refused",
  same: "confirmed",
  different: "noted",
};

/** As the server's next answer would be: the request no longer waits, and is in the recent list. */
function decided(data: RequestsData, form: FormData, result: DecisionResult): RequestsData {
  const request = data.waiting.find((one) => one.id === form.get("bookingId"));
  if (!request || (result !== "confirmed" && result !== "refused")) return data;
  const reason = form.get("reason");
  const row: DecidedRequest = {
    ...request,
    stationLabels: request.stations.map((station) => station.label),
    outcome: result,
    refusalReason: result === "refused" ? (reason as DecidedRequest["refusalReason"]) : null,
    decidedBy: null,
    inGgleap: false,
    login: null,
    decidedAt: new Date().toISOString(),
  };
  return {
    ...data,
    waiting: data.waiting.filter((one) => one !== request),
    recent: [row, ...data.recent],
    asOf: new Date().toISOString(),
  };
}

/** The screen with no server: a press waits a moment, as the real one does, and answers. */
export function SampleRequests({
  data,
  answer,
  words,
}: {
  data: RequestsData | null;
  answer?: DecisionResult;
  words: MessageWords;
}) {
  const [shown, setShown] = useState(data);
  async function decide(form: FormData) {
    await new Promise((done) => setTimeout(done, 400));
    const result = answer ?? suits[String(form.get("decision"))] ?? "invalid";
    setShown((now) => now && decided(now, form, result));
    return result;
  }
  return <RequestsScreen data={shown} decide={decide} words={words} />;
}
