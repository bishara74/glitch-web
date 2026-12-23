import type { CallableEndpoint } from "../../src/server/ggleap/client";
import { endpoints } from "../../src/server/ggleap/schemas";
import type { Journal } from "./journal";

/** A write that nobody said yes to, or on something the spikes did not make. Nothing was sent. */
export class BlockedWrite extends Error {
  override name = "BlockedWrite";
}

export type Budget = Partial<Record<CallableEndpoint, number>>;

const text = (input: unknown, field: string): string => {
  const value = (input as Record<string, unknown>)[field];
  return typeof value === "string" ? value : "";
};

/**
 * Every call of a spike goes through here, on its way to the client. A write needs a yes for that
 * endpoint, and as many as were announced. A change or a delete also needs an id from the journal,
 * so a mistake in a spike cannot touch anybody's booking or customer.
 */
export class Gate {
  private budget: Budget = {};
  private mayUndo = false;
  /** The test customer the developer picked. The only one whose balance or group may change. */
  testCustomer: string | null = null;

  constructor(private readonly journal: Journal) {}

  /** After a yes. */
  allow(budget: Budget): void {
    for (const [name, count] of Object.entries(budget) as [CallableEndpoint, number][]) {
      this.budget[name] = (this.budget[name] ?? 0) + count;
    }
    this.mayUndo = true;
  }

  private isOurs(endpoint: CallableEndpoint, input: unknown): boolean {
    switch (endpoint) {
      case "bookings/update":
      case "bookings/finish":
      case "bookings/delete":
        return this.journal.has("booking", text(input, "BookingUuid"));
      case "users/delete":
      case "users/reset-password":
        return this.journal.has("customer", text(input, "Uuid"));
      case "transactions/refund":
        return this.journal.has("top-up", text(input, "TransactionUuid"));
      case "users/add-balance":
        return this.testCustomer !== null && text(input, "Uuid") === this.testCustomer;
      case "consoles/user-action":
        return this.journal.open.some(
          (entry) =>
            entry.kind === "console-login" &&
            entry.device === text(input, "DeviceUuid") &&
            entry.user === text(input, "UserUuid"),
        );
      case "user-groups/apply-free-group": {
        const users = (input as { UserUuids: string[] }).UserUuids;
        return this.journal.open.some(
          (entry) => entry.kind === "group" && users.length === 1 && users[0] === entry.user,
        );
      }
      case "bookings/create":
      case "users/create":
        return true;
      default:
        return false;
    }
  }

  private isUndo(endpoint: CallableEndpoint, input: unknown): boolean {
    if (endpoint === "consoles/user-action") return text(input, "Action") === "Logout";
    if (endpoint === "user-groups/apply-free-group") {
      const group = text(input, "UserGroupUuid");
      return this.journal.open.some((entry) => entry.kind === "group" && entry.before === group);
    }
    return (
      ["bookings/delete", "bookings/finish", "users/delete", "transactions/refund"] as string[]
    ).includes(endpoint);
  }

  /** Throws unless the call may go out. It uses up one from the budget. */
  check(endpoint: CallableEndpoint, input: unknown): void {
    if (endpoints[endpoint].kind === "read") return;
    if (!this.isOurs(endpoint, input)) {
      throw new BlockedWrite(`${endpoint}: this was not made by the spikes, so it stays as it is`);
    }
    if (this.isUndo(endpoint, input) && this.mayUndo) return;
    const left = this.budget[endpoint] ?? 0;
    if (left < 1) throw new BlockedWrite(`${endpoint}: nobody said yes to this`);
    this.budget[endpoint] = left - 1;
  }
}
