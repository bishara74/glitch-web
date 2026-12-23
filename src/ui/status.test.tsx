import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OfflineBar } from "./OfflineBar";
import { Loading, Skeleton } from "./Skeleton";
import { useOffline } from "./useOffline";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Bar() {
  return <OfflineBar offline={useOffline()}>You are offline.</OfflineBar>;
}

describe("OfflineBar with useOffline", () => {
  it("appears in a region that was already there, and goes when the connection is back", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    render(<Bar />);
    const region = screen.getByRole("status");
    expect(region).toBeEmptyDOMElement();

    online.mockReturnValue(false);
    act(() => window.dispatchEvent(new Event("offline")));
    expect(region).toHaveTextContent("You are offline.");

    online.mockReturnValue(true);
    act(() => window.dispatchEvent(new Event("online")));
    expect(region).toBeEmptyDOMElement();
  });
});

describe("Loading", () => {
  it("says once that something is loading and hides the blocks", () => {
    render(
      <Loading label="Loading your bookings">
        <Skeleton className="h-6" />
      </Loading>,
    );
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(/^Loading your bookings$/);
    expect(status.querySelector(".skeleton")).toHaveAttribute("aria-hidden", "true");
  });
});
