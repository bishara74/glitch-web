import type { bookingDeleteReasons, CorrelationIdEndpoint } from "../../src/server/ggleap/schemas";
import {
  seedConsoles,
  seedGroups,
  seedMachines,
  seedUsers,
  type Console,
  type Machine,
  type User,
  type UserGroup,
} from "./seed";

export type Booking = {
  uuid: string;
  name: string;
  start: number;
  minutes: number;
  machines: string[];
  consoles: string[];
  userUuid: string | null;
  guestName: string | null;
  color: string;
  additionalInfo: string | null;
  otp: string | null;
  shouldLockPc: boolean;
  metadata: Record<string, string> | null;
  createdFrom: string;
  updatedAt: number;
  finishedAt: number | null;
  deleted: boolean;
  deleteReason: (typeof bookingDeleteReasons)[number] | null;
};
export type Session = {
  uuid: string;
  userUuid: string;
  machineUuid: string | null;
  deviceUuid: string | null;
  start: number;
  end: number | null;
};
export type TopUp = {
  uuid: string;
  number: number;
  at: number;
  amount: number;
  employeeUuid: string;
  user: User;
  refundedAt: number | null;
};
/** Coins that came or went, as the activity log shows them. */
export type CoinChange = { uuid: string; at: number; userUuid: string; amount: number };

/** Everything the fake center holds. A reset throws it away and makes a new one. */
export type State = {
  machines: Machine[];
  consoles: Console[];
  groups: UserGroup[];
  users: User[];
  bookings: Booking[];
  sessions: Session[];
  topUps: TopUp[];
  coinChanges: CoinChange[];
  /** Answers already given, by endpoint and X-Correlation-Id, with the input they were for. */
  answered: Map<string, { input: string; answer: unknown }>;
  /** Whether a repeated X-Correlation-Id gets the first answer, instead of running again. */
  replay: Record<CorrelationIdEndpoint, boolean>;
  /** False as in the spec: no Metadata in booking answers. Spike S1 settles it. */
  returnMetadata: boolean;
};

export const newState = (now: number): State => ({
  machines: seedMachines(now),
  consoles: seedConsoles(),
  groups: seedGroups(),
  users: seedUsers(now),
  bookings: [],
  sessions: [],
  topUps: [],
  coinChanges: [],
  answered: new Map(),
  // Top-ups start without it, so that a blind retry pays twice and a test can see it.
  replay: { "users/create": true, "users/add-balance": false, "transactions/refund": true },
  returnMetadata: false,
});

export type Device = Pick<Session, "machineUuid" | "deviceUuid">;

export function startSession(state: State, userUuid: string, device: Device, now: number): void {
  const session = { uuid: crypto.randomUUID(), userUuid, ...device, start: now, end: null };
  state.sessions.push(session);
}

/** Ends the open sessions on a device: all of them, or one customer's. */
export function endSessions(state: State, device: Device, now: number, userUuid?: string): void {
  for (const session of state.sessions) {
    const here =
      session.machineUuid === device.machineUuid && session.deviceUuid === device.deviceUuid;
    if (here && session.end === null && (!userUuid || session.userUuid === userUuid)) {
      session.end = now;
    }
  }
}
