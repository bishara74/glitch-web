import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useCodeDetails } from "./useCodeDetails";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("an old delivery's check that fires late leaves the new delivery alone", () => {
  const listen = vi.spyOn(document, "addEventListener");
  const onCodeExpired = vi.fn();
  const { result } = renderHook(() => useCodeDetails(true, onCodeExpired));
  const send = (challenge: string) =>
    act(() => result.current.delivered("a@example.com", { recipient: "a@example.com", challenge }));
  send("old");
  const oldCheck = listen.mock.calls.findLast(([type]) => type === "visibilitychange")?.[1];
  if (typeof oldCheck !== "function") throw new Error("No check for the old delivery");
  act(() => void vi.advanceTimersByTime(599_000));
  send("new");
  act(() => void vi.advanceTimersByTime(2000));

  // As it would between React's commit and the clean-up of the old effect.
  act(() => oldCheck(new Event("visibilitychange")));

  expect(result.current.delivery?.challenge).toBe("new");
  expect(onCodeExpired).not.toHaveBeenCalled();
});
