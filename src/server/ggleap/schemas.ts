/**
 * The ggLeap public API as GLITCH uses it: one request and one response schema per endpoint.
 *
 * This file has no `server-only` import on purpose: the fake and the scripts load it outside
 * Next.js. It holds no secret and no logic. Browser code must still not import it.
 *
 * Where the facts come from:
 * - Field names, types and enums: ggLeap's own spec (swagger-public.yaml, "ggCircuit BE API" 1.0.0,
 *   read 2026-12-23). Treat them as CONFIRMED BY THE SPEC, not yet by a live response.
 * - "GUESS (Sx)": the spec does not say. Spike Sx settles it, and T-009 updates this file.
 *
 * Rules:
 * - Requests are strict: a field ggLeap does not know is our typo.
 * - Responses ignore extra fields. A field we do not read is optional here even where the spec
 *   requires it, so ggLeap can drop it without breaking us.
 * - The spec documents no error status and no error body, only 200 and 204.
 */
import { z } from "zod";

const id = z.string().min(1);

/**
 * A device's id and name go to the database in one statement with those of all others, so they must
 * be what it can store: a UUID, and text without half characters or a zero byte.
 */
const deviceId = z.guid();
const deviceText = z
  .string()
  .refine((text) => !/\p{Surrogate}/u.test(text) && !text.includes("\0"), {
    error: "cannot be stored",
  });

/** GUESS (S1): a date in a response is ISO 8601 with "Z" or an offset. */
const utcDateTime = z.iso.datetime({ offset: true });

/** .NET may leave out a false flag or send null. GUESS (S4, S9): both mean false. */
const flag = z
  .boolean()
  .nullish()
  .transform((value) => value ?? false);

/** A value ggLeap adds later becomes the fallback, so one new word cannot blank the whole map. */
const openEnum = <const T extends string>(values: readonly T[], fallback: NoInfer<T>) =>
  z.string().transform((value): T => values.find((known) => known === value) ?? fallback);

// Query strings carry text; the client passes real booleans and numbers.
const queryFlag = z.union([
  z.boolean(),
  z.enum(["true", "false"]).transform((text) => text === "true"),
]);
const queryInt = z.union([
  z.int(),
  z
    .string()
    .regex(/^\d+$/)
    .transform((text) => Number(text)),
]);

const timeFrames = [
  "Custom",
  "Today",
  "Yesterday",
  "ThisWeek",
  "Last7Days",
  "ThisMonth",
  "LastMonth",
  "LastYear",
] as const;

/** Endpoints that answer 204 with no body. */
const noContent = z.undefined();
const noInput = z.strictObject({});

// ---------------------------------------------------------------------------------------------
// Sign-in. The JWT is valid for 10 minutes and travels as `Authorization: Bearer <jwt>`.
// The spec says only "an Authorization header"; ggLeap's own documentation page adds "Bearer ".
// The spec limits this endpoint to 5 requests a minute.

const authRequest = z.strictObject({ AuthToken: id });
const authResponse = z.object({ Jwt: id });

// ---------------------------------------------------------------------------------------------
// Devices

export const machineStates = [
  "Unknown",
  "StartingUp",
  "ReadyForUser",
  "ShuttingDown",
  "Off",
  "UserLoggedIn",
  "UserLoggingIn",
  "AdminMode",
  "Restarting",
  "IdleShuttingDown",
] as const;

export const deviceTypes = [
  "Other",
  "Ps3",
  "Ps4",
  "Wii",
  "WiiU",
  "Xbox360",
  "XboxOne",
  "NintendoSwitch",
  "Ps5",
  "XboxSeriesX",
  "XboxSeriesS",
  "GoogleStadia",
  "AmazonLuna",
  "HTCVive",
  "Oculus",
  "Retro",
] as const;

export const machineSchema = z.object({
  Uuid: deviceId,
  Name: deviceText,
  GroupUuid: deviceText.nullish(),
  State: openEnum(machineStates, "Unknown"),
  LastUpdate: utcDateTime.nullish(),
  LastStateUpdate: utcDateTime.nullish(),
  /** GUESS (S11): set while a customer is signed in, and empty for a guest. */
  UserUuid: z.string().nullish(),
  HasGuest: flag,
  IsLocked: flag,
  LockedByAdmin: flag,
  LockedByPlayer: flag,
});

/** GUESS (S4): `Users` holds user UUIDs, and a console in use has a user or a guest. */
export const consoleSchema = z.object({
  Uuid: deviceId,
  Name: deviceText,
  Type: openEnum(deviceTypes, "Other"),
  GroupUuid: deviceText.nullish(),
  Deleted: flag,
  Users: z.array(z.string()),
  Guests: z.array(z.string()),
});

/** GUESS (S4): a login needs a device and a user; the spec marks every field as nullable. */
const consoleActionRequest = z.strictObject({
  DeviceUuid: id.nullish(),
  DeviceName: id.nullish(),
  UserUuid: id.nullish(),
  Action: z.enum(["Login", "Logout"]),
});

// ---------------------------------------------------------------------------------------------
// Bookings

export const bookingDeleteReasons = [
  "Other",
  "Canceled",
  "NoShow",
  "PaymentSessionExpired",
] as const;

const metadata = z.record(z.string(), z.string());
const bookingName = z.string().min(1).max(128);
const guestName = z.string().min(1).max(30);
const otp = z.string().regex(/^[0-9]{4}$/);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/**
 * Center-local time, so no "Z". GUESS (S1): the spec gives no pattern.
 * The date and the time must exist: no 30 February, no 24:00.
 */
const localDateTime = z.iso
  .datetime({ local: true })
  .refine((text) => !text.endsWith("Z"), { error: "Local time has no Z" });

/** The spec says create takes 1 to 4320 minutes. GUESS (S1): update has the same bounds. */
const bookingMinutes = z.int().min(1).max(4320);

/**
 * The fields of `Booking` in a create call. Left out because GLITCH does not use them:
 * GamePassCoupons, AutoGamePasses, TaxesIncludedInPrices.
 */
export const newBookingSchema = z
  .strictObject({
    /** Required. Comes back in get-bookings, which Metadata may not. */
    Name: bookingName,
    /** UTC. Set exactly one of Start and StartLocal. */
    Start: utcDateTime.nullish(),
    StartLocal: localDateTime.nullish(),
    Duration: bookingMinutes,
    /** Required, and empty for a console-only booking. PCs and consoles may be mixed. */
    Machines: z.array(id),
    ConsoleUuids: z.array(id).nullish(),
    UserUuid: id.nullish(),
    GuestName: guestName.nullish(),
    BookerEmail: z.email().max(256).nullish(),
    BookerPhone: z.string().max(32).nullish(),
    Color: color.optional(),
    /** The spec says customers can see this text. */
    AdditionalInfo: z.string().max(280).nullish(),
    Otp: otp.nullish(),
    ShouldLockPc: z.boolean().optional(),
    /** Values are text only, so `controllers` is "2" and not 2. */
    Metadata: metadata.nullish(),
  })
  .refine((booking) => Boolean(booking.Start) !== Boolean(booking.StartLocal), {
    error: "Set exactly one of Start and StartLocal",
    path: ["Start"],
  });

const createBookingRequest = z.strictObject({ Booking: newBookingSchema });
const createBookingResponse = z.object({ BookingUuid: id });

/** A field left out stays as it is. Unlike in create, the spec allows no nulls here. */
const updateBookingRequest = z
  .strictObject({
    BookingUuid: id,
    Name: bookingName.optional(),
    Start: utcDateTime.optional(),
    StartLocal: localDateTime.optional(),
    Duration: bookingMinutes.optional(),
    Machines: z.array(id).optional(),
    ConsoleUuids: z.array(id).optional(),
    UserUuid: id.optional(),
    GuestName: guestName.optional(),
    BookerEmail: z.email().max(256).optional(),
    BookerPhone: z.string().max(32).optional(),
    Color: color.optional(),
    AdditionalInfo: z.string().max(280).optional(),
    Otp: otp.optional(),
    ShouldLockPc: z.boolean().optional(),
    Metadata: metadata.optional(),
  })
  .refine((booking) => !(booking.Start && booking.StartLocal), {
    error: "Set only one of Start and StartLocal",
    path: ["Start"],
  });

const finishBookingRequest = z.strictObject({ BookingUuid: id });
const deleteBookingRequest = z.strictObject({
  BookingUuid: id,
  Reason: z.enum(bookingDeleteReasons).optional(),
  /** The spec says the customer sees this text. */
  ReasonText: z.string().max(280).nullish(),
});

const bookingMachineSchema = z.object({
  Uuid: id,
  Name: z.string().nullish(),
  GroupUuid: z.string().nullish(),
  GroupName: z.string().nullish(),
  RoomUuid: z.string().nullish(),
  RoomName: z.string().nullish(),
});

const bookingConsoleSchema = z.object({
  DeviceUuid: id,
  Name: z.string(),
  DeviceType: openEnum(deviceTypes, "Other"),
  GroupUuid: z.string().nullish(),
});

export const bookingSchema = z.object({
  BookingUuid: id,
  Name: z.string(),
  /** UTC. Work out the end from Start + Duration, not from the local times. */
  Start: utcDateTime,
  StartLocal: z.string().nullish(),
  EndLocal: z.string().nullish(),
  /** Minutes. */
  Duration: z.int(),
  Machines: z.array(z.string()),
  /** Note the name: `ConsoleUuids` in a request, `Consoles` in a response. */
  Consoles: z.array(z.string()),
  ExpandedMachines: z.array(bookingMachineSchema).nullish(),
  ExpandedConsoles: z.array(bookingConsoleSchema).nullish(),
  UserUuid: z.string().nullish(),
  GuestName: z.string().nullish(),
  AdditionalInfo: z.string().nullish(),
  ShouldLockPc: flag,
  CreatedFromClient: z.string().nullish(),
  UpdatedAt: z.string().nullish(),
  /** GUESS (S1): when staff ended it. Ask `isFinished`, which believes only a moment that can be it. */
  FinishedAt: z.string().nullish(),
  /** GUESS (S1): deleted bookings may still be listed, so always check this flag. */
  Deleted: flag,
  DeleteReason: z.string().nullish(),
  /** GUESS (S1): NOT in the spec's response, although create accepts it. Never rely on it. */
  Metadata: metadata.nullish(),
});

/**
 * At most two center-local days per call, so a week takes four calls.
 * GUESS (S1): without Date, ggLeap uses today.
 */
const getBookingsRequest = z.strictObject({
  Date: z.iso.date().optional(),
  Days: queryInt.pipe(z.int().min(1).max(2)).optional(),
  OnlyStartedSinceDate: queryFlag.optional(),
  ExpandMachines: queryFlag.optional(),
  ExpandGamePasses: queryFlag.optional(),
  ExpandConsoles: queryFlag.optional(),
});
const getBookingsResponse = z.object({ Bookings: z.array(bookingSchema) });

const getBookingRequest = z.strictObject({
  BookingUuid: id,
  ExpandMachines: queryFlag.optional(),
  ExpandConsoles: queryFlag.optional(),
});
const getBookingResponse = z.object({ Booking: bookingSchema });

/** PCs only; there is no such check for consoles. Start and Duration in steps of 15 minutes. */
const availableMachinesRequest = z.strictObject({
  Start: utcDateTime.nullish(),
  StartLocal: localDateTime.nullish(),
  Duration: bookingMinutes.multipleOf(15),
  RoomUuid: id.optional(),
  PcGroupUuid: id.nullish(),
  /** Needs PcGroupUuid. */
  Quantity: z.int().min(1).nullish(),
  /** The booking being changed, so that it does not block itself. */
  BookingUuid: id.nullish(),
  SelectedMachines: z.array(id).nullish(),
  UserUuid: id.nullish(),
  /** True when left out: PCs in use right now are not returned. */
  ExcludeOccupiedMachines: z.boolean().optional(),
});
const availableMachinesResponse = z.object({ Machines: z.array(bookingMachineSchema) });

/**
 * Moves bookings OFF a PC. ggLeap picks the new PC; the caller can only exclude some.
 * To move a booking to a chosen PC, call bookings/update with Machines.
 */
const reassignMachineRequest = z.strictObject({
  MachineUuid: id,
  BookingUuids: z.array(id),
  ExcludeMachineUuids: z.array(id).nullish(),
});
export const validationFailureSchema = z.object({
  PropertyName: z.string(),
  Message: z.string(),
  ErrorCode: z.string().nullish(),
});
const reassignMachineResponse = z.object({
  Bookings: z.array(bookingSchema),
  /** Keyed by booking UUID. */
  NotReassignedBookings: z.record(z.string(), validationFailureSchema),
});

// ---------------------------------------------------------------------------------------------
// Customers

const checkUsernameRequest = z.strictObject({ Username: id });
const checkUsernameResponse = z.object({ Exists: z.boolean() });

/**
 * Needs an X-Correlation-Id header (see `correlationIdEndpoints`).
 * GUESS (S9): Username is required here although the spec allows null, and the rules for
 * passwords and for unique email addresses are unknown.
 */
const createUserRequest = z.strictObject({
  User: z.strictObject({
    Username: z.string().min(1).max(30),
    FirstName: z.string().max(30).nullish(),
    LastName: z.string().max(30).nullish(),
    // The bounds are ours: long enough for anyone, short enough to clean out of a log.
    Password: z.string().max(128).nullish(),
    Phone: z.string().max(32).nullish(),
    Email: z.email().optional(),
    Birthdate: utcDateTime.nullish(),
    Notes: z.string().max(1000).nullish(),
  }),
});
/**
 * GUESS (S9): a refused sign-up may come back as 200 with `Errors` filled, so check `Errors`
 * and not only the status.
 */
const createUserResponse = z.object({ UserUuid: z.string(), Errors: z.array(z.string()) });

/**
 * Sets a temporary sign-in; ggLeap's answer carries nothing to send the customer.
 * The spec makes TemporaryPassword optional, and WITHOUT it the player signs in with NO password.
 * So it is required here.
 */
const resetPasswordRequest = z.strictObject({
  Uuid: id,
  /** 5 minutes to 7 days; 60 when left out. */
  ExpiresInMinutes: z.int().nullish(),
  TemporaryPassword: z.string().min(1).max(128),
});
/** A failure arrives here, with status 200 (GUESS S9). */
const resetPasswordResponse = z.object({
  Error: z.enum(["Unknown", "UserNotFound", "InvalidExpiry", "InvalidTemporaryPassword"]).nullish(),
});

const userDetailsRequest = z
  .strictObject({ Uuid: id.optional(), Username: id.optional(), Email: id.optional() })
  .refine((query) => Boolean(query.Uuid ?? query.Username ?? query.Email), {
    error: "Set Uuid, Username or Email",
    path: ["Uuid"],
  });

export const userSchema = z.object({
  Uuid: id,
  Username: z.string().nullish(),
  Email: z.string().nullish(),
  FirstName: z.string().nullish(),
  LastName: z.string().nullish(),
  Phone: z.string().nullish(),
  Balance: z.number(),
  /** GUESS (S7): the level group after apply-free-group. */
  GroupUuid: z.string().nullish(),
  /** GUESS (S9): the unit; the spec names none. */
  TimeRemaining: z.number().nullish(),
  RegisteredAt: utcDateTime.nullish(),
  LastSeen: utcDateTime.nullish(),
  Deleted: flag,
  Locked: flag,
});
/** A soft delete. GUESS (S9): the username stays taken. */
const deleteUserRequest = z.strictObject({ Uuid: id });

/** GUESS (S9): an unknown customer gives 200 without a User. The spec does not require it. */
const userDetailsResponse = z.object({ User: userSchema.nullish() });

/** Paged. The page size is not in the spec (GUESS S2), so follow PaginationToken until null. */
const userSummariesRequest = z.strictObject({ PaginationToken: id.optional() });
export const userSummarySchema = z.object({
  Uuid: id,
  Username: z.string(),
  Email: z.string().nullish(),
  Phone: z.string().nullish(),
  FirstName: z.string().nullish(),
  LastName: z.string().nullish(),
  Balance: z.number(),
  GroupUuid: z.string().nullish(),
  Locked: flag,
});
const userSummariesResponse = z.object({
  Users: z.array(userSummarySchema),
  PaginationToken: z.string().nullish(),
});

// ---------------------------------------------------------------------------------------------
// Money and history

/**
 * Needs an X-Correlation-Id header, which the spec calls an idempotency key.
 * GUESS (S10): whether EmployeeUuid can be left out, and whether Amount may be negative.
 */
const addBalanceRequest = z.strictObject({
  Uuid: id,
  Amount: z.number(),
  PaymentMethod: z.enum(["Cash", "Card", "Balance"]),
  EmployeeUuid: id.nullish(),
});

/** The whole center's history: there is no filter by customer. GUESS (S10): newest first. */
const transactionHistoryRequest = z.strictObject({
  PaginationToken: id.optional(),
  Limit: queryInt.pipe(z.int().min(1)).optional(),
});
/** Type and Status are closed lists on purpose: money must not be misread. */
export const transactionSchema = z.object({
  TransactionUuid: z.string().nullish(),
  TransactionId: z.string().nullish(),
  MainTransactionUuid: z.string().nullish(),
  Type: z.enum(["Sale", "Refund"]),
  Status: z.enum(["Paid", "Cancelled", "Refunded"]),
  Source: z.string().nullish(),
  CanBeRefunded: flag,
  Details: z.object({
    DateTime: utcDateTime,
    TotalGross: z.number(),
    TotalCoins: z.number().nullish(),
    TotalQuantity: z.number().nullish(),
    Employee: z.object({ Uuid: z.string(), Name: z.string() }).nullish(),
    User: z.object({ Uuid: z.string(), Username: z.string() }).nullish(),
  }),
  /** GUESS (S10): how a balance top-up is named here. */
  Items: z
    .record(
      z.string(),
      z.object({
        Name: z.string().nullish(),
        Quantity: z.number(),
        GrossTotalValue: z.number(),
        PredefinedProductType: z.string().nullish(),
        BookingUuid: z.string().nullish(),
      }),
    )
    .nullish(),
});
const transactionHistoryResponse = z.object({
  Transactions: z.array(transactionSchema),
  PaginationToken: z.string().nullish(),
});

const searchTransactionsRequest = z.strictObject({
  /** GUESS (S10): needed for Start and End to count. */
  TimeFrameType: z.enum(timeFrames).optional(),
  Start: utcDateTime.optional(),
  End: utcDateTime.optional(),
  Limit: queryInt.pipe(z.int().min(1)).optional(),
  PaginationToken: id.optional(),
  IsRefund: queryFlag.optional(),
});
const searchTransactionsResponse = z.object({
  Transactions: z.array(transactionSchema).nullish(),
  PaginationToken: z.string().nullish(),
});

/** Needs an X-Correlation-Id header. GUESS (S10): a top-up can be refunded like a sale. */
const refundRequest = z.strictObject({
  TransactionUuid: id,
  IncreaseStock: z.boolean().optional(),
  /** What to refund: the keys of the sale's `Items`, with how many of each. */
  Cart: z.record(id, z.int().min(0)),
  /** Amounts for items that are refunded in part. Required, and empty for a full refund. */
  PartialRefundAmounts: z.record(id, z.number()),
  RefundSource: z.enum(["Cash", "Card", "Balance"]).optional(),
});

/** GUESS (S3): the actions with coins in them. The spec has some 200 others. */
export const coinActions = [
  "AdjustCoins",
  "SpentCoins",
  "ResetCoins",
  "CoinsPrizeAwarded",
] as const;
/** A page can be empty and still have a token for the next one. */
const activityLogRequest = z.strictObject({
  "UserUuids[]": z.array(id).max(100).optional(),
  "Actions[]": z.array(z.enum(coinActions)).optional(),
  /**
   * The spec does not call it required. Seen at the real ggLeap on 2026-12-26: a search with only
   * Actions[] and Limit is a 400. GUESS (S3): because this was missing.
   */
  TimeFrameType: z.enum(timeFrames),
  Start: utcDateTime.optional(),
  End: utcDateTime.optional(),
  Limit: queryInt.pipe(z.int().min(1)).optional(),
  PaginationToken: id.optional(),
});
const activityLogResponse = z.object({
  Entries: z.array(
    z.object({
      Uuid: z.string().nullish(),
      DateTime: utcDateTime.nullish(),
      Action: z.string().nullish(),
      UserUuid: z.string().nullish(),
      EmployeeUuid: z.string().nullish(),
      MachineUuid: z.string().nullish(),
      DeviceUuid: z.string().nullish(),
      IsGuest: flag,
      Data: z.record(z.string(), z.string().nullable()).nullish(),
    }),
  ),
  PaginationToken: z.string().nullish(),
});

/** GUESS (S3): UserUuid is needed, and Start and End select sessions that touch the range. */
const userSessionsRequest = z.strictObject({
  UserUuid: id,
  Start: utcDateTime.optional(),
  End: utcDateTime.optional(),
});
export const sessionSchema = z.object({
  Uuid: id,
  /** A PC session has MachineUuid; a console session has DeviceUuid. */
  MachineUuid: z.string().nullish(),
  DeviceUuid: z.string().nullish(),
  StartDateTime: utcDateTime,
  Seconds: z.number(),
  Ended: z.boolean(),
});
const userSessionsResponse = z.object({ Sessions: z.array(sessionSchema) });

// ---------------------------------------------------------------------------------------------
// Coins and levels

/** Keyed by user UUID. Zero balances are left out, and deleted customers may appear. */
const allCoinBalancesResponse = z.object({ Balances: z.record(z.string(), z.number()) });

/** One to 50 customers. GUESS (S3): sent as a repeated `UserUuids[]=` query parameter. */
const coinBalanceRequest = z.strictObject({
  "UserUuids[]": z.array(id).min(1).max(50),
});
/** GUESS (S3): a customer without coins may be missing from the map, which means 0. */
const coinBalanceResponse = z.object({ Balances: z.record(z.string(), z.number()) });

/** GUESS (S3): coins won in challenges and quests, and not every coin a customer earned. */
const coinsLeaderboardRequest = z.strictObject({
  PageSize: queryInt.pipe(z.int().min(1)).optional(),
  PageOffset: queryInt.pipe(z.int().min(0)).optional(),
  Period: z.enum(["Month", "Week"]).optional(),
  /** -1 is the period before. */
  PeriodOffset: z.union([z.int(), z.string().transform(Number)]).optional(),
});
const coinsLeaderboardResponse = z.object({
  Leaderboard: z.object({
    Items: z.array(
      z.object({
        UserUuid: z.string().nullish(),
        Username: z.string().nullish(),
        Total: z.number().nullish(),
        QuestCoins: z.number().nullish(),
        ChallengeCoins: z.number().nullish(),
        TimesAwarded: z.number().nullish(),
      }),
    ),
    Total: z.number().nullish(),
  }),
});

// From user-groups/list_v2. The spec marks user-groups/list as deprecated.
export const userGroupSchema = z.object({
  GroupUuid: id,
  Name: z.string(),
  Description: z.string().nullish(),
  /** Only a group that is not paid can be given with apply-free-group. */
  IsPaid: z.boolean(),
  UserCount: z.number().nullish(),
  /** GUESS (S7): percent (5 means 5%) and not a fraction. */
  ProductDiscountRate: z.number().nullish(),
  OfferDiscountRate: z.number().nullish(),
});
const userGroupsResponse = z.object({ Groups: z.array(userGroupSchema) });

const applyFreeGroupRequest = z.strictObject({
  UserUuids: z.array(id).min(1).max(20),
  UserGroupUuid: id,
});

// ---------------------------------------------------------------------------------------------
// Prices. The public API cannot list /pos/gamepasses: it only adds, updates, deletes and reorders
// them. Game passes are read here, as `Offers`.

/** GUESS (S5): prices are in shekels, tax included. */
export const productSchema = z.object({
  ProductUuid: id,
  Name: z.string().nullish(),
  CategoryUuid: z.string().nullish(),
  ProductType: z.string().nullish(),
  Price: z.number(),
  Description: z.string().nullish(),
  /** Final price per user group. */
  UserGroupPrices: z.record(z.string(), z.number()).nullish(),
});
export const gamePassSchema = z.object({
  OfferUuid: id,
  Name: z.string().nullish(),
  Price: z.number(),
  Description: z.string().nullish(),
  Seconds: z.number().nullish(),
  EligiblePcGroups: z.array(z.string()).nullish(),
  IsPriceInCoins: flag,
  UserGroupPrices: z.record(z.string(), z.number()).nullish(),
});
const productsRequest = z.strictObject({ PartnerCenterUuid: id.optional() });
const productsResponse = z.object({
  Products: z.array(productSchema),
  Offers: z.array(gamePassSchema),
});

// ---------------------------------------------------------------------------------------------

/**
 * GUESS (S2, S8, S9): the body of a refused call. The spec shows none, so every field is optional.
 * Decide by the HTTP status first.
 */
export const errorResponseSchema = z.object({
  Message: z.string().nullish(),
  ErrorCode: z.string().nullish(),
  ValidationFailures: z.array(validationFailureSchema).nullish(),
});

type Endpoint = {
  method: "GET" | "POST" | "DELETE";
  /** A write changes something at ggLeap, so the client never repeats it. */
  kind: "read" | "write";
  request: z.ZodType;
  response: z.ZodType;
};

/** Every endpoint GLITCH calls, by its path below the base URL. GET and DELETE requests are query strings. */
export const endpoints = {
  "authorization/public-api/auth": {
    method: "POST",
    kind: "read",
    request: authRequest,
    response: authResponse,
  },
  "machines/get-all": {
    method: "GET",
    kind: "read",
    request: noInput,
    response: z.object({ Machines: z.array(machineSchema) }),
  },
  "consoles/get-all": {
    method: "GET",
    kind: "read",
    request: noInput,
    response: z.object({ Devices: z.array(consoleSchema) }),
  },
  "consoles/user-action": {
    method: "POST",
    kind: "write",
    request: consoleActionRequest,
    response: noContent,
  },
  "bookings/get-bookings": {
    method: "GET",
    kind: "read",
    request: getBookingsRequest,
    response: getBookingsResponse,
  },
  "bookings/get-booking": {
    method: "GET",
    kind: "read",
    request: getBookingRequest,
    response: getBookingResponse,
  },
  "bookings/create": {
    method: "POST",
    kind: "write",
    request: createBookingRequest,
    response: createBookingResponse,
  },
  "bookings/update": {
    method: "POST",
    kind: "write",
    request: updateBookingRequest,
    response: noContent,
  },
  "bookings/finish": {
    method: "POST",
    kind: "write",
    request: finishBookingRequest,
    response: noContent,
  },
  "bookings/delete": {
    method: "POST",
    kind: "write",
    request: deleteBookingRequest,
    response: noContent,
  },
  "bookings/get-available-machines": {
    method: "POST",
    kind: "read",
    request: availableMachinesRequest,
    response: availableMachinesResponse,
  },
  "bookings/reassign-booked-machine": {
    method: "POST",
    kind: "write",
    request: reassignMachineRequest,
    response: reassignMachineResponse,
  },
  "users/check-username": {
    method: "GET",
    kind: "read",
    request: checkUsernameRequest,
    response: checkUsernameResponse,
  },
  "users/create": {
    method: "POST",
    kind: "write",
    request: createUserRequest,
    response: createUserResponse,
  },
  "users/reset-password": {
    method: "POST",
    kind: "write",
    request: resetPasswordRequest,
    response: resetPasswordResponse,
  },
  "users/user-details": {
    method: "GET",
    kind: "read",
    request: userDetailsRequest,
    response: userDetailsResponse,
  },
  "users/delete": {
    method: "DELETE",
    kind: "write",
    request: deleteUserRequest,
    response: noContent,
  },
  "users/summaries": {
    method: "GET",
    kind: "read",
    request: userSummariesRequest,
    response: userSummariesResponse,
  },
  "users/add-balance": {
    method: "POST",
    kind: "write",
    request: addBalanceRequest,
    response: noContent,
  },
  "transactions/history": {
    method: "GET",
    kind: "read",
    request: transactionHistoryRequest,
    response: transactionHistoryResponse,
  },
  "transactions/search": {
    method: "GET",
    kind: "read",
    request: searchTransactionsRequest,
    response: searchTransactionsResponse,
  },
  "transactions/refund": {
    method: "POST",
    kind: "write",
    request: refundRequest,
    response: noContent,
  },
  "activity-logs/search": {
    method: "GET",
    kind: "read",
    request: activityLogRequest,
    response: activityLogResponse,
  },
  "leaderboards/coins": {
    method: "GET",
    kind: "read",
    request: coinsLeaderboardRequest,
    response: coinsLeaderboardResponse,
  },
  "sessions/get-user-sessions": {
    method: "GET",
    kind: "read",
    request: userSessionsRequest,
    response: userSessionsResponse,
  },
  "coins/all-balances": {
    method: "GET",
    kind: "read",
    request: noInput,
    response: allCoinBalancesResponse,
  },
  "coins/balance": {
    method: "GET",
    kind: "read",
    request: coinBalanceRequest,
    response: coinBalanceResponse,
  },
  "user-groups/list_v2": {
    method: "GET",
    kind: "read",
    request: noInput,
    response: userGroupsResponse,
  },
  "user-groups/apply-free-group": {
    method: "POST",
    kind: "write",
    request: applyFreeGroupRequest,
    response: noContent,
  },
  "pos/products/get-all": {
    method: "GET",
    kind: "read",
    request: productsRequest,
    response: productsResponse,
  },
} as const satisfies Record<string, Endpoint>;

export type EndpointName = keyof typeof endpoints;

/** These need an `X-Correlation-Id` header. The spec: "Can be used as idempotency key". */
export const correlationIdEndpoints = [
  "users/create",
  "users/add-balance",
  "transactions/refund",
] as const satisfies readonly EndpointName[];
export type CorrelationIdEndpoint = (typeof correlationIdEndpoints)[number];

/** What a caller passes in. */
export type GgLeapRequest<N extends EndpointName> = z.input<(typeof endpoints)[N]["request"]>;
/** What a caller gets back after parsing. */
export type GgLeapResponse<N extends EndpointName> = z.output<(typeof endpoints)[N]["response"]>;

export type GgLeapMachine = z.output<typeof machineSchema>;
export type GgLeapConsole = z.output<typeof consoleSchema>;
export type GgLeapBooking = z.output<typeof bookingSchema>;
export type GgLeapNewBooking = z.input<typeof newBookingSchema>;
export type GgLeapUser = z.output<typeof userSchema>;
export type GgLeapUserSummary = z.output<typeof userSummarySchema>;
export type GgLeapTransaction = z.output<typeof transactionSchema>;
export type GgLeapSession = z.output<typeof sessionSchema>;
export type GgLeapUserGroup = z.output<typeof userGroupSchema>;
export type GgLeapProduct = z.output<typeof productSchema>;
export type GgLeapGamePass = z.output<typeof gamePassSchema>;
export type GgLeapErrorResponse = z.output<typeof errorResponseSchema>;
