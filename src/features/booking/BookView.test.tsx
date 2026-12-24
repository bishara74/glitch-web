import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapSnapshot } from "@/features/map/snapshot";
import { prices } from "@/server/map/prices";
import messages from "../../../messages/en.json";
import { BookView } from "./BookView";

/* The page's address is the window's, and the page draws again when it changes. */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(useSyncExternalStore(listen, () => location.search)),
}));
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/book" }));

const listeners = new Set<() => void>();
const listen = (heard: () => void) => {
  listeners.add(heard);
  return () => listeners.delete(heard);
};
const replace = window.history.replaceState.bind(window.history);

beforeEach(() => {
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    replace(...args);
    listeners.forEach((heard) => heard());
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  replace(null, "", "/");
});

function snapshot(busy: MapSnapshot["busy"]): MapSnapshot {
  return {
    readAt: "2026-11-19T20:00:00.000Z",
    liveAt: null,
    live: {},
    busy,
    closedStations: [],
    prices,
    rules: {
      minMinutes: 60,
      maxMinutes: 360,
      stepMinutes: 60,
      raceMinMinutes: 30,
      raceMaxMinutes: 180,
      raceStepMinutes: 30,
      horizonDays: 7,
      leadMinutes: 10,
      walkinBufferMinutes: 60,
      maxStations: 10,
      bookingEnabled: true,
    },
    schedule: {
      hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        opens: "12:00",
        closes: "02:00",
        closed: false,
      })),
      closures: [],
      utcOffsetMinutes: null,
    },
  };
}

/** A clock time of the night of Thursday 19 November in Bethlehem. */
const night = (time: string, day = 19) => new Date(`2026-11-${day}T${time}:00+02:00`);

const view = (now: Date, busy: MapSnapshot["busy"] = []) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <BookView
      snapshot={snapshot(busy)}
      now={now}
      isStale={false}
      staleMinutes={0}
      isOffline={false}
      heading={null}
    />
  </NextIntlClientProvider>
);

const open = (query: string, now: Date) => {
  replace(null, "", `/book${query}`);
  return render(view(now));
};

const dayButtons = () => screen.getAllByRole("button", { name: /Booking day/ });
const panel = () => screen.getByRole("complementary");

describe("late at night", () => {
  it("shows the next day everywhere, and the panel works on it", () => {
    open("?d=pc&t=vip&s=20", night("01:00", 20));
    for (const button of dayButtons()) expect(button.textContent).toBe("Tomorrow");
    expect(panel().textContent).toContain("Friday 20 November");
    fireEvent.click(screen.getByRole("button", { name: "21:00" }));
    expect(screen.getByRole("button", { name: "21:00" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Longer" }));
    expect(panel().textContent).toContain("21:00 to 23:00");
    fireEvent.click(dayButtons()[0] as HTMLElement);
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Tomorrow");
  });

  it("moves on when the last start passes while the page is open, keeping the keyboard", () => {
    const { rerender } = open("?d=pc&t=vip", night("00:45", 20));
    expect(dayButtons()[0]?.textContent).toBe("Today");
    const last = screen.getByRole("button", { name: "01:00" });
    act(() => last.focus());
    rerender(view(night("00:55", 20)));
    expect(dayButtons()[0]?.textContent).toBe("Tomorrow");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "01:00" }));
  });

  it("stays on a picked day with nothing left, says so and offers no dead control", () => {
    open("?d=ps5&t=vip", night("01:00", 20));
    fireEvent.click(dayButtons()[0] as HTMLElement);
    fireEvent.click(screen.getByRole("option", { name: /Today/ }));
    expect(location.search).toContain("day=2026-11-19");
    expect(dayButtons()[0]?.textContent).toBe("Today");
    expect(panel().textContent).toContain("Thursday 19 November");
    expect(panel().textContent).toContain(messages.book.noTimes);
    expect(panel().querySelectorAll("button, input")).toHaveLength(0);
  });
});

describe("a picked station that somebody else takes", () => {
  const taken = (label: string) => ({
    id: label,
    stationId: `pc-${label}` as MapSnapshot["busy"][number]["stationId"],
    from: night("20:00").toISOString(),
    to: night("23:00").toISOString(),
  });
  const chip = (label: string) => screen.getByRole("button", { name: `Remove station ${label}` });

  it("passes the focus of its chip to the neighbour, then to the list", async () => {
    const now = night("19:45");
    const { rerender } = open("?d=pc&t=vip&s=20,21", now);
    act(() => chip("20").focus());
    await act(async () => rerender(view(now, [taken("20")])));
    expect(document.activeElement).toBe(chip("21"));
    await act(async () => rerender(view(now, [taken("20"), taken("21")])));
    expect(document.activeElement?.textContent).toBe(messages.book.panelEmpty);
  });

  it("leaves the focus alone once it has moved on", async () => {
    const now = night("19:45");
    const { rerender } = open("?d=pc&t=vip&s=20,21", now);
    act(() => chip("20").focus());
    await act(async () => chip("20").blur());
    await act(async () => rerender(view(now, [taken("20")])));
    expect(document.activeElement).toBe(document.body);
  });
});
