import { toUtcText } from "../center-time";
import { invalid } from "../errors";
import { page } from "../page";
import { fakeIds, seedGamePasses, seedProducts } from "../seed";
import type { TopUp } from "../state";
import { findUser } from "./customers";
import { alsoInSpec, define } from "./define";

const HISTORY_PER_PAGE = 50;

/** GUESS (S10): how a top-up looks in the history. */
const describeTopUp = ({ uuid, number, at, amount, employeeUuid, user }: TopUp) =>
  alsoInSpec(
    {
      TransactionUuid: uuid,
      TransactionId: String(number),
      Type: "Sale" as const,
      Status: "Paid" as const,
      Source: "Employee",
      CanBeRefunded: true,
      Details: {
        DateTime: toUtcText(at),
        TotalGross: amount,
        TotalCoins: 0,
        TotalQuantity: 1,
        Employee: { Uuid: employeeUuid, Name: "GLITCH Web" },
        User: alsoInSpec(
          { Uuid: user.uuid, Username: user.username },
          { FirstName: user.firstName ?? "", LastName: user.lastName ?? "" },
        ),
      },
      Items: {
        balance: {
          Name: "Balance",
          Quantity: 1,
          GrossTotalValue: amount,
          PredefinedProductType: "Balance",
          BookingUuid: null,
        },
      },
    },
    { CenterUuid: fakeIds.center },
  );

export const moneyEndpoints = {
  // GUESS (S10): EmployeeUuid may be left out, and only amounts above zero
  // with at most two decimals are accepted.
  ...define("users/add-balance", (input, { state, now }) => {
    const user = findUser(state, input.Uuid);
    if (!user) throw invalid("Uuid", "The user was not found");
    if (input.Amount <= 0) throw invalid("Amount", "Amount must be above zero");
    if (Number(input.Amount.toFixed(2)) !== input.Amount) {
      throw invalid("Amount", "Amount has more than two decimals");
    }
    user.balance = Number((user.balance + input.Amount).toFixed(2));
    state.topUps.push({
      uuid: crypto.randomUUID(),
      number: state.topUps.length + 1,
      at: now,
      amount: input.Amount,
      employeeUuid: input.EmployeeUuid ?? fakeIds.employee,
      user,
    });
    return undefined;
  }),

  ...define("transactions/history", (input, { state }) => {
    const newestFirst = state.topUps.toReversed();
    const { items, next } = page(
      newestFirst,
      input.Limit ?? HISTORY_PER_PAGE,
      input.PaginationToken,
    );
    return { Transactions: items.map(describeTopUp), PaginationToken: next };
  }),

  ...define("sessions/get-user-sessions", (input, { state, now }) => {
    const from = input.Start ? Date.parse(input.Start) : -Infinity;
    const to = input.End ? Date.parse(input.End) : Infinity;
    const sessions = state.sessions.filter(
      ({ userUuid, start, end }) =>
        userUuid === input.UserUuid && start < to && (end ?? now) >= from,
    );
    return {
      Sessions: sessions.map(({ uuid, machineUuid, deviceUuid, start, end }) => ({
        Uuid: uuid,
        MachineUuid: machineUuid,
        DeviceUuid: deviceUuid,
        StartDateTime: toUtcText(start),
        Seconds: Math.round(((end ?? now) - start) / 1000),
        Ended: end !== null,
      })),
    };
  }),

  ...define("coins/all-balances", (_input, { state }) => ({
    Balances: Object.fromEntries(
      state.users.filter(({ coins }) => coins !== 0).map(({ uuid, coins }) => [uuid, coins]),
    ),
  })),

  // GUESS (S3): unknown customers are left out.
  ...define("coins/balance", (input, { state }) => ({
    Balances: Object.fromEntries(
      state.users
        .filter(({ uuid }) => input["UserUuids[]"].includes(uuid))
        .map(({ uuid, coins }) => [uuid, coins]),
    ),
  })),

  ...define("pos/products/get-all", (_input, { state }) => {
    const pricesFor = (price: number, discount: "playDiscount" | "productDiscount") =>
      Object.fromEntries(
        state.groups.map((group) => [group.uuid, price * (1 - group[discount] / 100)]),
      );
    const answer = {
      Products: seedProducts.map(({ uuid, name, price, type }) => ({
        ProductUuid: uuid,
        Name: name,
        ProductType: type,
        Price: price,
        UserGroupPrices: pricesFor(price, "productDiscount"),
      })),
      Offers: seedGamePasses.map(({ uuid, name, price, hours, groups }) => ({
        OfferUuid: uuid,
        Name: name,
        Price: price,
        Seconds: hours * 3600,
        EligiblePcGroups: groups.map((group) => fakeIds.pcGroup(group)),
        IsPriceInCoins: false,
        UserGroupPrices: pricesFor(price, "playDiscount"),
      })),
    };
    return alsoInSpec(answer, { ComboDeals: [] });
  }),
};
