import type { Calls } from "./calls";
import type { Entry, Journal } from "./journal";
import { centerTime } from "./kit";
import { fitting, isRefunded, salesSince, type Sale } from "./sales";
import { findOurBooking } from "./tracked";

export const saleText = ({ Details }: Sale): string =>
  `${Details.TotalGross} ILS on ${centerTime(new Date(Details.DateTime))}`;

/**
 * What ggLeap still shows of a change of ours, as a sentence. Null when nothing is left of it, and
 * undefined when ggLeap could not be read.
 */
export async function stillThere(
  calls: Calls,
  journal: Journal,
  entry: Entry,
): Promise<string | null | undefined> {
  switch (entry.kind) {
    case "booking": {
      const text = `ggLeap still shows the booking "${entry.code}".`;
      if (!entry.id) {
        const found = await findOurBooking(calls, entry);
        if (!found.ok) return undefined;
        return found.data && !found.data.Deleted && !found.data.FinishedAt ? text : null;
      }
      const now = await calls.read("bookings/get-booking", { BookingUuid: entry.id });
      if (!now.ok) return now.error.kind === "not_found" ? null : undefined;
      return now.data.Booking.Deleted || now.data.Booking.FinishedAt ? null : text;
    }
    case "customer": {
      const who = entry.id ? { Uuid: entry.id } : { Username: entry.username };
      const now = await calls.read("users/user-details", who);
      if (!now.ok) return now.error.kind === "not_found" ? null : undefined;
      const isGone = !now.data.User || now.data.User.Deleted;
      return isGone ? null : `ggLeap still shows the customer "${entry.username}".`;
    }
    case "console-login": {
      const now = await calls.read("consoles/get-all", {});
      const found = now.ok ? now.data.Devices.find(({ Uuid }) => Uuid === entry.device) : undefined;
      if (!found) return undefined;
      const isOn = found.Users.includes(entry.user);
      return isOn ? "ggLeap still shows the test customer on the test console." : null;
    }
    case "group": {
      const now = await calls.read("users/user-details", { Uuid: entry.user });
      if (!now.ok || !now.data.User) return undefined;
      const isBack = now.data.User.GroupUuid === entry.before;
      return isBack ? null : "ggLeap still shows the test customer in another user group.";
    }
    case "top-up": {
      const sales = await salesSince(calls, entry);
      if (!sales) return undefined;
      const paid = fitting(sales, entry, journal).filter((sale) => !isRefunded(sales, sale));
      if (paid.length === 0) return null;
      return `ggLeap still shows as paid, and not refunded: ${paid.map(saleText).join("; ")}.`;
    }
  }
}

/** What a person has to do in the ggLeap admin, in this order. */
export async function stepsFor(calls: Calls, entry: Entry, sales: Sale[] = []): Promise<string[]> {
  if (entry.kind === "booking") {
    return [
      `Open the bookings around ${centerTime(new Date(entry.start))} in the ggLeap admin.`,
      `Delete the booking "${entry.code}" if it is there.`,
    ];
  }
  if (entry.kind === "customer") {
    return [
      "Open the customers in the ggLeap admin.",
      `Delete the customer "${entry.username}" if it is there.`,
    ];
  }
  const user = await calls.read("users/user-details", { Uuid: entry.user });
  const name = (user.ok && user.data.User?.Username) || "the test customer";
  if (entry.kind === "console-login") {
    return [
      "Open the consoles in the ggLeap admin.",
      `Log ${name} out if ${name} is on the test console.`,
    ];
  }
  if (entry.kind === "group") {
    // The admin shows names, not ids.
    const groups = await calls.read("user-groups/list_v2", {});
    const old = groups.ok
      ? groups.data.Groups.find(({ GroupUuid }) => GroupUuid === entry.before)
      : null;
    return [
      `Open the customer ${name} in the ggLeap admin.`,
      `Change the user group back to ${old ? `"${old.Name}"` : "the one from before this test"} if it is another one.`,
    ];
  }
  const sent = centerTime(new Date(entry.at));
  const fits =
    sales.length > 1
      ? "These fit, and staff may have made some of them"
      : "This one fits, and is most likely ours";
  const list = sales.length > 0 ? ` ${fits}: ${sales.map(saleText).join("; ")}.` : "";
  return [
    `Open the sales of ${name} in the ggLeap admin, from ${sent} on.`,
    `Refund it if there is a top-up of ${entry.amount} ILS that is not refunded. ` +
      "Refund the one made at about the time we sent ours, unless staff tell you it is theirs. " +
      `We sent ours on ${sent}. The balance before this top-up was ${entry.balanceBefore} ILS.${list}`,
  ];
}
