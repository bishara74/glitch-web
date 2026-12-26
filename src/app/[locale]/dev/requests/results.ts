import type { DecisionResult } from "@/features/admin/decision-result";

/** Every answer of `decideRequest`, so that each can be looked at with `?answer=`. */
export const decisionResults = [
  "confirmed",
  "sending",
  "failed",
  "refused",
  "in_ggleap",
  "already_decided",
  "needs_answer",
  "noted",
  "changed",
  "expired",
  "clash",
  "forbidden",
  "invalid",
  "unavailable",
] as const satisfies readonly DecisionResult[];
