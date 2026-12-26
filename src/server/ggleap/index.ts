import "server-only";
import { serverEnv } from "@/lib/env";
import { createApi } from "./api";
import { createCall, type Call } from "./client";
import { realTime } from "./deps";
import { logToConsole } from "./log";
import { databaseStore } from "./store";

export type { GgleapError, GgleapErrorKind, GgleapResult } from "./errors";
export type { Priority } from "./store";
export { refusedByUs } from "./errors";
export { isFinished, isLive, withCode } from "./find-booking";
export type * from "./schemas";

let live: Call | undefined;

/** Made on first use, because the environment is not there during the build. */
const call: Call = (endpoint, input, options) => {
  live ??= createCall({
    baseUrl: serverEnv().GGLEAP_BASE_URL,
    authToken: serverEnv().GGLEAP_AUTH_TOKEN,
    store: databaseStore(),
    fetch: (request) => fetch(request),
    log: logToConsole,
    ...realTime,
  });
  return live(endpoint, input, options);
};

export const {
  getMachines,
  getConsoles,
  signInOrOutOfConsole,
  getBookings,
  getBooking,
  readBookings,
  findBookingByCode,
  createBooking,
  updateBooking,
  finishBooking,
  deleteBooking,
  getAvailableMachines,
  reassignBookedMachine,
  checkUsername,
  createUser,
  resetPassword,
  getUserDetails,
  getUserSummaries,
  deleteUser,
  addBalance,
  getTransactions,
  searchTransactions,
  refundTransaction,
  searchActivityLogs,
  getUserSessions,
  getAllCoinBalances,
  getCoinBalances,
  getCoinsLeaderboard,
  getUserGroups,
  applyFreeGroup,
  getProducts,
} = createApi(call);
