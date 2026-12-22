import { toUtcText } from "../center-time";
import { invalid } from "../errors";
import { page } from "../page";
import { fakeIds, type User } from "../seed";
import type { State } from "../state";
import { alsoInSpec, define } from "./define";

/** Small on purpose, so the six customers take two pages and nobody forgets the second one. */
const SUMMARIES_PER_PAGE = 5;

const same = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b) && a?.toLowerCase() === b?.toLowerCase();

export const findUser = (state: State, uuid: string | null | undefined): User | undefined =>
  state.users.find((user) => user.uuid === uuid);

const describeUser = (user: User) => ({
  Uuid: user.uuid,
  Username: user.username,
  Email: user.email,
  FirstName: user.firstName,
  LastName: user.lastName,
  Phone: user.phone,
  Balance: user.balance,
  GroupUuid: user.groupUuid,
  Locked: false,
});

export const customerEndpoints = {
  ...define("users/check-username", ({ Username }, { state }) => ({
    Exists: state.users.some((user) => same(user.username, Username)),
  })),

  // GUESS (S9): a taken username or email comes back as 200 with Errors.
  ...define("users/create", ({ User: input }, { state, now }) => {
    const errors: string[] = [];
    if (state.users.some((user) => same(user.username, input.Username))) {
      errors.push("Username is already in use");
    }
    if (state.users.some((user) => same(user.email, input.Email))) {
      errors.push("Email is already in use");
    }
    if (errors.length > 0) return { UserUuid: "", Errors: errors };

    // The password is checked for nothing and kept nowhere.
    const user: User = {
      uuid: crypto.randomUUID(),
      username: input.Username,
      firstName: input.FirstName ?? null,
      lastName: input.LastName ?? null,
      email: input.Email ?? null,
      phone: input.Phone ?? null,
      balance: 0,
      coins: 0,
      groupUuid: fakeIds.group(1),
      registeredAt: now,
    };
    state.users.push(user);
    return { UserUuid: user.uuid, Errors: [] };
  }),

  ...define("users/reset-password", (input, { state }) => {
    if (!findUser(state, input.Uuid)) return { Error: "UserNotFound" as const };
    const minutes = input.ExpiresInMinutes ?? 60;
    const isValid = minutes >= 5 && minutes <= 7 * 24 * 60;
    return isValid ? {} : { Error: "InvalidExpiry" as const };
  }),

  ...define("users/user-details", (input, { state }) => {
    const user = state.users.find(
      ({ uuid, username, email }) =>
        uuid === input.Uuid || same(username, input.Username) || same(email, input.Email),
    );
    if (!user) return {};
    const answer = {
      ...describeUser(user),
      TimeRemaining: 0,
      RegisteredAt: toUtcText(user.registeredAt),
      LastSeen: null,
      Deleted: false,
    };
    const synced = { FirstName: false, LastName: false, PhoneNumber: false, DateOfBirth: false };
    return { User: alsoInSpec(answer, { GgIdentitySyncedFields: synced }) };
  }),

  ...define("users/summaries", ({ PaginationToken }, { state }) => {
    const { items, next } = page(state.users, SUMMARIES_PER_PAGE, PaginationToken);
    return { Users: items.map(describeUser), PaginationToken: next };
  }),

  ...define("user-groups/list", (_input, { state }) => ({
    Groups: state.groups.map((group) =>
      alsoInSpec(
        {
          GroupUuid: group.uuid,
          Name: group.name,
          Description: "",
          IsFree: true,
          IsPaid: false,
          UserCount: state.users.filter((user) => user.groupUuid === group.uuid).length,
          ProductDiscountRate: { HasValue: true, Value: group.productDiscount },
          OfferDiscountRate: { HasValue: true, Value: group.playDiscount },
        },
        { CenterUuid: fakeIds.center, MembershipTermsInfoMap: {}, MembershipTermsInfoMapV2: {} },
      ),
    ),
  })),

  ...define("user-groups/apply-free-group", (input, { state }) => {
    const group = state.groups.find(({ uuid }) => uuid === input.UserGroupUuid);
    if (!group) throw invalid("UserGroupUuid", "The user group was not found");
    const users = input.UserUuids.map((uuid) => findUser(state, uuid));
    if (users.includes(undefined)) throw invalid("UserUuids", "A user was not found");
    for (const user of users) if (user) user.groupUuid = group.uuid;
    return undefined;
  }),
};
