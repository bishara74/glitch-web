"use client";

import { useTranslations } from "next-intl";
import { AlertIcon, DoneIcon } from "@/ui/icons";
import type { DecisionResult } from "./decision-result";
import { isProblem } from "./requestView";

/** What became of a press, where it was pressed. The page's live region reads it out. */
export function RequestResult({ result }: { result: DecisionResult }) {
  const t = useTranslations("requestsPage.results");
  const problem = isProblem(result);
  return (
    <p
      data-result={result}
      className={`type-text-strong flex gap-2 bg-surface-raised p-3 inset-ring ${problem ? "inset-ring-danger" : "inset-ring-line"}`}
    >
      {problem ? (
        <AlertIcon className="mt-0.5" size={20} />
      ) : (
        <DoneIcon className="mt-0.5" size={20} />
      )}
      <span className="min-w-0">{t(result)}</span>
    </p>
  );
}
