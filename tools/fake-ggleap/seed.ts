import type { deviceTypes, machineStates } from "../../src/server/ggleap/schemas";

/** Fixed ids, so that tests and local data can point at a device or a customer. */
const fixedId = (kind: number, n: number) =>
  `00000000-0000-4000-8${String(kind).padStart(3, "0")}-${String(n).padStart(12, "0")}`;

const pcGroups = { Regular: fixedId(3, 1), VIP: fixedId(3, 2) } as const;
type PcGroup = keyof typeof pcGroups;

export const fakeIds = {
  center: fixedId(0, 1),
  employee: fixedId(0, 2),
  /** PC 1 to 34. */
  machine: (n: number) => fixedId(1, n),
  /** PS5 1 to 7: P1 to P7 on our map. Console 8 is R1, a PS4. */
  console: (n: number) => fixedId(2, n),
  pcGroup: (name: PcGroup) => pcGroups[name],
  /** Level 1 (Rookie) to 5 (Legend). */
  group: (n: number) => fixedId(4, n),
  /** Customer 1 to 6; 1 is glitch_test. */
  user: (n: number) => fixedId(5, n),
  testUser: fixedId(5, 1),
};

export type Machine = {
  uuid: string;
  name: string;
  group: PcGroup;
  room: { uuid: string; name: string };
  state: (typeof machineStates)[number];
  userUuid: string | null;
  hasGuest: boolean;
  changedAt: number;
};
export type Console = {
  uuid: string;
  name: string;
  type: (typeof deviceTypes)[number];
  deleted: boolean;
  users: string[];
  guests: string[];
};
export type User = {
  uuid: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  balance: number;
  coins: number;
  groupUuid: string;
  registeredAt: number;
  deleted?: boolean;
};
export type UserGroup = {
  uuid: string;
  name: string;
  playDiscount: number;
  productDiscount: number;
};

const rooms = {
  corridor: { uuid: fixedId(6, 1), name: "PC corridor" },
  vip1: { uuid: fixedId(6, 2), name: "VIP room 1" },
  vip2: { uuid: fixedId(6, 3), name: "VIP room 2" },
};
const roomOf = (n: number) => (n <= 14 ? rooms.corridor : n <= 24 ? rooms.vip1 : rooms.vip2);
const numbers = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

/** 01 to 14 regular, 15 to 34 VIP, as in docs/FLOOR-PLANS.md. */
export const seedMachines = (now: number): Machine[] =>
  numbers(34).map((n) => ({
    uuid: fakeIds.machine(n),
    name: `PC ${String(n).padStart(2, "0")}`,
    group: n <= 14 ? "Regular" : "VIP",
    room: roomOf(n),
    state: "ReadyForUser",
    userUuid: null,
    hasGuest: false,
    changedAt: now,
  }));

export const seedConsoles = (): Console[] =>
  numbers(8).map((n) => ({
    uuid: fakeIds.console(n),
    name: n === 8 ? "R1" : `PS5 ${n}`,
    type: n === 8 ? "Ps4" : "Ps5",
    deleted: false,
    users: [],
    guests: [],
  }));

/** The five levels, with the discounts of BUILD-PLAN 7.2. */
export const seedGroups = (): UserGroup[] =>
  (
    [
      ["Rookie", 0, 0],
      ["Player", 5, 0],
      ["Pro", 10, 5],
      ["Glitcher", 15, 10],
      ["Legend", 20, 15],
    ] as const
  ).map(([name, playDiscount, productDiscount], i) => ({
    uuid: fakeIds.group(i + 1),
    name,
    playDiscount,
    productDiscount,
  }));

/**
 * Invented people. glitch_test starts with no balance and no coins.
 * Phones: +1 202 555 0100 to 0199 are reserved for fiction, so nobody can own them. Any +970 or
 * +972 mobile might be a real person's. They pass our stored format, "+" and 7 to 15 digits.
 */
export const seedUsers = (now: number): User[] =>
  (
    [
      ["glitch_test", "Glitch", "Test", 0, 0, 1],
      ["fake_nour", "Nour", "Example", 35, 640, 1],
      ["fake_karim", "Karim", "Example", 12.5, 2_300, 2],
      ["fake_lina", "Lina", "Example", 80, 7_150, 3],
      ["fake_yousef", "Yousef", "Example", 5, 21_400, 4],
      ["fake_dana", "Dana", "Example", 150, 52_000, 5],
    ] as const
  ).map(([username, firstName, lastName, balance, coins, level], i) => ({
    uuid: fakeIds.user(i + 1),
    username,
    firstName,
    lastName,
    email: `${username}@example.test`,
    phone: `+1202555010${i + 1}`,
    balance,
    coins,
    groupUuid: fakeIds.group(level),
    registeredAt: now - (i + 1) * 30 * 86_400_000,
  }));

export const seedProducts = [
  { uuid: fixedId(7, 1), name: "Extra controller", price: 3, type: "Generic" },
  { uuid: fixedId(7, 2), name: "Water", price: 2, type: "Snacks" },
  { uuid: fixedId(7, 3), name: "Energy drink", price: 8, type: "Snacks" },
] as const;

export const seedGamePasses = [
  { uuid: fixedId(8, 1), name: "3 hours", price: 20, hours: 3, groups: ["Regular"] },
  { uuid: fixedId(8, 2), name: "3 hours VIP", price: 30, hours: 3, groups: ["VIP"] },
  { uuid: fixedId(8, 3), name: "10 hours", price: 60, hours: 10, groups: ["Regular", "VIP"] },
] as const;
