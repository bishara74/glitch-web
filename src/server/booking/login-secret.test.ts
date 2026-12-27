// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { lockPassword, openPassword } from "./login-secret";

beforeAll(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
});
afterAll(() => vi.unstubAllEnvs());

const password = "كلمة سر 🎮 with spaces ";
const key = randomUUID();

it("opens again for its own booking, however the key is written", () => {
  const locked = lockPassword(password, key.toUpperCase());
  expect(openPassword(locked, key)).toBe(password);
  expect(locked).not.toContain(password);
});

it("is never the same text twice", () => {
  expect(lockPassword(password, key)).not.toBe(lockPassword(password, key));
});

it("does not open for another booking, or when a part was changed or cut off", () => {
  const locked = lockPassword(password, key);
  expect(openPassword(locked, randomUUID())).toBeNull();
  const bytes = Buffer.from(locked.slice(3), "base64url");
  for (const place of [0, 12, bytes.length - 1]) {
    const changed = Buffer.from(bytes);
    changed.writeUInt8(changed.readUInt8(place) ^ 1, place);
    expect(openPassword(`v1.${changed.toString("base64url")}`, key)).toBeNull();
  }
  expect(openPassword(`v1.${bytes.subarray(0, -1).toString("base64url")}`, key)).toBeNull();
  for (const text of ["", "v1.", "v1", `v2.${locked.slice(3)}`, `${locked}.x`, password]) {
    expect(openPassword(text, key)).toBeNull();
  }
});
