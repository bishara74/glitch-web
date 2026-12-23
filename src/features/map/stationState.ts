import type { StationId } from "./geometry";

export type StationState =
  | { kind: "free" }
  | { kind: "booked"; from: string | null; to: string | null } // ISO times; null when unknown
  | { kind: "playing"; until: string | null };

export type StationStates = Record<StationId, StationState>;
