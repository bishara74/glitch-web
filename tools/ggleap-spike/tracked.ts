import type { GgleapError, GgleapResult } from "../../src/server/ggleap/errors";
import type { GgLeapBooking, GgLeapNewBooking } from "../../src/server/ggleap/schemas";
import type { Calls } from "./calls";
import type { EntryOf, Journal } from "./journal";

const DAY = 86_400_000;
/** Nothing was done: ggLeap refused it, or it never went out. */
const didNothing = (error: GgleapError) => error.outcome !== "unknown";

export const makeCode = (spike: string): string =>
  `glitch-spike-${spike.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}`;

export type NewBooking = Omit<GgLeapNewBooking, "Name">;

/** Our booking, looked up by its code. The devices must fit too, or we leave it alone. */
export async function findOurBooking(
  { read }: Calls,
  { code, start, devices }: Pick<EntryOf<"booking">, "code" | "start" | "devices">,
): Promise<GgleapResult<GgLeapBooking | null>> {
  // Two days on each side: a time zone we got wrong moves a booking by hours.
  for (const days of [-2, 0, 2]) {
    const Date_ = new Date(Date.parse(start) + days * DAY).toISOString().slice(0, 10);
    const answer = await read("bookings/get-bookings", { Date: Date_, Days: 2 });
    if (!answer.ok) return answer;
    const found = answer.data.Bookings.find(
      ({ Name, Machines, Consoles }) =>
        Name === code && [...Machines, ...Consoles].every((device) => devices.includes(device)),
    );
    if (found) return { ok: true, data: found };
  }
  return { ok: true, data: null };
}

/** The writes of the spikes. Each is in the journal before it goes out. */
export class Tracked {
  constructor(
    private readonly calls: Calls,
    private readonly journal: Journal,
    private readonly spike: string,
  ) {}

  /** `ok` also when the answer got lost and the booking was found. */
  async createBooking(
    booking: NewBooking,
    { start, devices }: { start: Date; devices: string[] },
  ): Promise<GgleapResult<{ id: string; code: string }>> {
    const code = makeCode(this.spike);
    const entry = { code, start: start.toISOString(), devices };
    const key = this.journal.add(this.spike, { kind: "booking", id: null, ...entry });
    const answer = await this.calls.write("bookings/create", {
      Booking: { ...booking, Name: code },
    });
    if (answer.ok) {
      this.journal.setId(key, answer.data.BookingUuid);
      return { ok: true, data: { id: answer.data.BookingUuid, code } };
    }
    if (didNothing(answer.error)) {
      this.journal.remove(key);
      return answer;
    }
    const found = await findOurBooking(this.calls, entry);
    if (!found.ok || !found.data) return answer; // The clean-up looks again.
    this.journal.setId(key, found.data.BookingUuid);
    return { ok: true, data: { id: found.data.BookingUuid, code } };
  }

  /** A new customer. ggLeap may refuse with status 200, and then `errors` says why. */
  async createCustomer(
    username: string,
    more: { Password: string; Email?: string; Phone?: string },
  ): Promise<GgleapResult<{ id: string; errors: string[] }>> {
    const key = this.journal.add(this.spike, { kind: "customer", id: null, username });
    const User = { Username: username, FirstName: "Glitch", LastName: "Spike", ...more };
    const correlationId = crypto.randomUUID();
    const answer = await this.calls.write("users/create", { User }, correlationId);
    if (!answer.ok) {
      if (didNothing(answer.error)) this.journal.remove(key);
      return answer;
    }
    const { UserUuid: id, Errors: errors } = answer.data;
    if (id) this.journal.setId(key, id);
    else this.journal.remove(key);
    return { ok: true, data: { id, errors } };
  }

  /** Keeps in the journal how sure we are. */
  private note(key: string, answer: GgleapResult<undefined>): void {
    if (answer.ok) this.journal.setClear(key);
    else if (didNothing(answer.error)) this.journal.remove(key);
  }

  async logInToConsole(device: string, user: string): Promise<GgleapResult<undefined>> {
    const key = this.journal.add(this.spike, { kind: "console-login", device, user });
    const input = { DeviceUuid: device, UserUuid: user, Action: "Login" as const };
    const answer = await this.calls.write("consoles/user-action", input);
    this.note(key, answer);
    return answer;
  }

  async applyGroup(user: string, before: string, group: string): Promise<GgleapResult<undefined>> {
    const key = this.journal.add(this.spike, { kind: "group", user, before });
    const input = { UserUuids: [user], UserGroupUuid: group };
    const answer = await this.calls.write("user-groups/apply-free-group", input);
    this.note(key, answer);
    return answer;
  }

  async topUp(input: {
    user: string;
    amount: number;
    balanceBefore: number;
    /** The transactions that are there already. */
    known: string[];
    correlationId: string;
    /** The X-Correlation-Id was used before. */
    isRepeat: boolean;
  }): Promise<GgleapResult<undefined>> {
    const { correlationId, ...entry } = input;
    const key = this.journal.add(this.spike, {
      kind: "top-up",
      id: null,
      refundId: crypto.randomUUID(),
      ...entry,
    });
    const answer = await this.calls.write(
      "users/add-balance",
      { Uuid: entry.user, Amount: entry.amount, PaymentMethod: "Cash" },
      correlationId,
    );
    this.note(key, answer);
    return answer;
  }
}
