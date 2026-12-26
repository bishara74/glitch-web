import { ok } from "@/lib/result";
import type { Call } from "./client";
import { refuse, unknownUsername, type GgleapResult } from "./errors";
import { findBookingByCode, readBookings } from "./find-booking";
import { privateValues, redactText } from "./redact";
import type { GgLeapRequest } from "./schemas";
import type { Priority } from "./store";

type Options = { priority: Priority; signal?: AbortSignal };
/** One id per submitted form, used again only for the same form. */
type FormOptions = Options & { correlationId: string };

/** One function per endpoint. ggLeap's names stay as they are in `schemas.ts`. */
export function createApi(call: Call) {
  const read = (options: Options) => ({ ...options, kind: "read" as const });
  const write = <O extends Options>(options: O) => ({ ...options, kind: "write" as const });

  return {
    // Devices
    getMachines: (options: Options) => call("machines/get-all", {}, read(options)),
    getConsoles: (options: Options) => call("consoles/get-all", {}, read(options)),
    signInOrOutOfConsole: (input: GgLeapRequest<"consoles/user-action">, options: Options) =>
      call("consoles/user-action", input, write(options)),

    // Bookings
    getBookings: (input: GgLeapRequest<"bookings/get-bookings">, options: Options) =>
      call("bookings/get-bookings", input, read(options)),
    getBooking: (input: GgLeapRequest<"bookings/get-booking">, options: Options) =>
      call("bookings/get-booking", input, read(options)),
    /** All bookings on the dates of `window`, in as many calls as that takes. */
    readBookings: (window: { from: Date; to: Date }, options: Options) =>
      readBookings(call, window, options),
    findBookingByCode: (code: string, window: { from: Date; to: Date }, options: Options) =>
      findBookingByCode(call, code, window, options),
    createBooking: (input: GgLeapRequest<"bookings/create">, options: Options) =>
      call("bookings/create", input, write(options)),
    updateBooking: (input: GgLeapRequest<"bookings/update">, options: Options) =>
      call("bookings/update", input, write(options)),
    finishBooking: (input: GgLeapRequest<"bookings/finish">, options: Options) =>
      call("bookings/finish", input, write(options)),
    deleteBooking: (input: GgLeapRequest<"bookings/delete">, options: Options) =>
      call("bookings/delete", input, write(options)),
    getAvailableMachines: (
      input: GgLeapRequest<"bookings/get-available-machines">,
      options: Options,
    ) => call("bookings/get-available-machines", input, read(options)),
    /** ggLeap picks the new PC. To choose it, use `updateBooking` with `Machines`. */
    reassignBookedMachine: (
      input: GgLeapRequest<"bookings/reassign-booked-machine">,
      options: Options,
    ) => call("bookings/reassign-booked-machine", input, write(options)),

    // Customers
    checkUsername: (input: GgLeapRequest<"users/check-username">, options: Options) =>
      call("users/check-username", input, read(options)),

    /** A refused sign-up comes back as a 200 with `Errors`; here it is a `validation` error. */
    async createUser(
      input: GgLeapRequest<"users/create">,
      options: FormOptions,
    ): Promise<GgleapResult<{ UserUuid: string }>> {
      const answer = await call("users/create", input, write(options));
      if (!answer.ok) return answer;
      const { UserUuid, Errors } = answer.data;
      if (UserUuid !== "" && Errors.length === 0) return ok({ UserUuid });
      if (UserUuid === "" && Errors.length > 0) {
        const hide = privateValues(input);
        const fields = Errors.slice(0, 10).map((reason) => redactText(reason, hide));
        return refuse("validation", "ggLeap refused the sign-up", { fields });
      }
      return refuse("server", "ggLeap's sign-up answer is unclear", { outcome: "unknown" });
    },

    /** A failure comes back as a 200 with `Error`; here it is an error like any other. */
    async resetPassword(
      input: GgLeapRequest<"users/reset-password">,
      options: Options,
    ): Promise<GgleapResult<undefined>> {
      const answer = await call("users/reset-password", input, write(options));
      if (!answer.ok) return answer;
      const problem = answer.data.Error;
      if (!problem) return ok(undefined);
      const message = `ggLeap refused the password reset: ${problem}`;
      if (problem === "UserNotFound") return refuse("not_found", message);
      if (problem === "Unknown") return refuse("server", message, { outcome: "unknown" });
      return refuse("validation", message);
    },

    /** A username that nobody has is `not_found`. */
    getUserDetails: async (input: GgLeapRequest<"users/user-details">, options: Options) =>
      unknownUsername(input, await call("users/user-details", input, read(options))),
    getUserSummaries: (input: GgLeapRequest<"users/summaries">, options: Options) =>
      call("users/summaries", input, read(options)),

    /** Only a soft delete: ggLeap keeps the customer as deleted. */
    deleteUser: (input: GgLeapRequest<"users/delete">, options: Options) =>
      call("users/delete", input, write(options)),

    // Money and history
    /** On `outcome: "unknown"` staff check ggLeap by hand. Never send it again by itself. */
    addBalance: (input: GgLeapRequest<"users/add-balance">, options: FormOptions) =>
      call("users/add-balance", input, write(options)),
    getTransactions: (input: GgLeapRequest<"transactions/history">, options: Options) =>
      call("transactions/history", input, read(options)),
    searchTransactions: (input: GgLeapRequest<"transactions/search">, options: Options) =>
      call("transactions/search", input, read(options)),
    /** On `outcome: "unknown"` staff check ggLeap by hand, as for a top-up. */
    refundTransaction: (input: GgLeapRequest<"transactions/refund">, options: FormOptions) =>
      call("transactions/refund", input, write(options)),
    searchActivityLogs: (input: GgLeapRequest<"activity-logs/search">, options: Options) =>
      call("activity-logs/search", input, read(options)),
    getUserSessions: (input: GgLeapRequest<"sessions/get-user-sessions">, options: Options) =>
      call("sessions/get-user-sessions", input, read(options)),

    // Coins, levels and prices
    getAllCoinBalances: (options: Options) => call("coins/all-balances", {}, read(options)),
    getCoinBalances: (input: GgLeapRequest<"coins/balance">, options: Options) =>
      call("coins/balance", input, read(options)),
    getCoinsLeaderboard: (input: GgLeapRequest<"leaderboards/coins">, options: Options) =>
      call("leaderboards/coins", input, read(options)),
    getUserGroups: (options: Options) => call("user-groups/list_v2", {}, read(options)),
    applyFreeGroup: (input: GgLeapRequest<"user-groups/apply-free-group">, options: Options) =>
      call("user-groups/apply-free-group", input, write(options)),
    /** Products, and the game passes as `Offers`. */
    getProducts: (options: Options) => call("pos/products/get-all", {}, read(options)),
  };
}
