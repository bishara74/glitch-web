import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AdminStatus } from "./AdminStatus";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

const { refresh, router } = vi.hoisted(() => {
  const refresh = vi.fn();
  return { refresh, router: { refresh } };
});
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => router,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("refreshes server data every thirty seconds only in a visible online tab", () => {
  vi.useFakeTimers();
  refresh.mockClear();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const time = "2026-12-23T12:00:00Z";
  const { unmount } = render(
    <AdminStatus
      liveAt={time}
      asOf={time}
      lastSync="Last sync"
      labels={{ stale: "Stale", fresh: "Fresh", offline: "Offline", refresh: "Refresh" }}
    />,
  );
  act(() => {
    vi.advanceTimersByTime(29_000);
  });
  expect(refresh).not.toHaveBeenCalled();
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(refresh).toHaveBeenCalledTimes(1);

  visibility.mockReturnValue("hidden");
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(refresh).toHaveBeenCalledTimes(1);

  visibility.mockReturnValue("visible");
  online.mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event("offline"));
    vi.advanceTimersByTime(60_000);
  });
  expect(refresh).toHaveBeenCalledTimes(1);

  online.mockReturnValue(true);
  act(() => {
    window.dispatchEvent(new Event("online"));
    vi.advanceTimersByTime(30_000);
  });
  expect(refresh).toHaveBeenCalledTimes(2);
  const editor = document.createElement("dialog");
  editor.open = true;
  document.body.append(editor);
  try {
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(refresh).toHaveBeenCalledTimes(2);
  } finally {
    editor.remove();
  }
  act(() => {
    vi.advanceTimersByTime(30_000);
  });
  expect(refresh).toHaveBeenCalledTimes(3);
  unmount();
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(refresh).toHaveBeenCalledTimes(3);
});
