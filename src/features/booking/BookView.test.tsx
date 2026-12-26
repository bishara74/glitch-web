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

const view = (now: Date, busy: MapSnapshot["busy"] = [], shown = snapshot(busy)) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <BookView
      snapshot={shown}
      now={now}
      isStale={false}
      staleMinutes={0}
      isOffline={false}
      heading={null}
    />
  </NextIntlClientProvider>
);

const open = (query: string, now: Date, busy: MapSnapshot["busy"] = []) => {
  replace(null, "", `/book${query}`);
  return render(view(now, busy));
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

describe("the window the map answers for", () => {
  const evening = night("19:45");
  const phoneLine = () => document.querySelector("[data-book-bar] .type-picks")?.textContent;
  const range = (id: MapSnapshot["busy"][number]["stationId"], from: string, to: string) => ({
    id: `${id} ${from}`,
    stationId: id,
    from: night(from).toISOString(),
    to: night(to).toISOString(),
  });
  const chipsAt = (time: string) =>
    screen.queryByRole("button", { name: messages.details.timeTaken.replace("{time}", time) });
  const longer = () => screen.getByRole("button", { name: messages.details.more });
  const raceFull = [range("race-1", "20:00", "20:30")];

  it("is said before the words of the phone's line when the address chose it", () => {
    open("?d=pc&t=vip&at=21:00&len=120", evening);
    expect(phoneLine()).toContain("Today");
    expect(phoneLine()).toContain("21:00–23:00");
    expect(phoneLine()).toContain(messages.book.tapFree);
  });

  it("strikes a start once a station it is taken for is picked, and stops + before it", () => {
    open("?d=pc&t=vip", evening, [range("pc-20", "22:00", "23:00")]);
    expect(chipsAt("22:00")).toBeNull();
    expect(longer().getAttribute("aria-disabled")).toBeNull();
    cleanup();
    open("?d=pc&t=vip&s=20", evening, [range("pc-20", "22:00", "23:00")]);
    expect(chipsAt("22:00")?.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(longer());
    expect(longer().getAttribute("aria-disabled")).toBe("true");
    expect(panel().textContent).toContain("20:00 to 22:00");
  });

  it("offers the start times when nothing lit is free, and the phone says so in words", () => {
    open("?d=race", evening, raceFull);
    expect(phoneLine()).toBe(messages.book.nothingFree);
    const offer = screen.getByRole("button", { name: messages.book.nothingFreeTime });
    act(() => offer.focus());
    fireEvent.click(offer);
    expect(document.activeElement?.textContent).toBe("20:30");
    fireEvent.click(document.activeElement as HTMLElement);
    expect(screen.queryByRole("button", { name: messages.book.nothingFreeTime })).toBeNull();
  });

  it("offers no other time when the day has none", () => {
    open("?d=race", evening, [range("race-1", "12:00", "23:59")]);
    expect(screen.queryByRole("button", { name: messages.book.nothingFreeTime })).not.toBeNull();
    cleanup();
    const allDay = { ...range("race-1", "12:00", "13:00"), to: night("03:00", 20).toISOString() };
    open("?d=race", evening, [allDay]);
    expect(screen.queryByRole("button", { name: messages.book.nothingFreeTime })).toBeNull();
    expect(panel().textContent).toContain(messages.book.nothingFree);
  });

  it("asks how many controllers for picked consoles, whatever the filter says", () => {
    open("?s=P1", evening);
    expect(panel().textContent).toContain(messages.details.controllers);
    cleanup();
    open("?s=20", evening);
    expect(panel().textContent).not.toContain(messages.details.controllers);
  });
});

describe("the owner's clock override", () => {
  it("tells the room tags and the start chips", () => {
    // The center's clock runs an hour ahead of the zone data's: 19:45 there reads 20:45.
    const changed = snapshot([
      {
        id: "ps-7",
        stationId: "ps-7",
        from: night("20:00").toISOString(),
        to: night("22:00").toISOString(),
      },
    ]);
    changed.schedule.utcOffsetMinutes = 180;
    replace(null, "", "/book?d=ps5&t=vip");
    const { container } = render(view(night("19:45"), [], changed));
    const tags = [...container.querySelectorAll(".map-tag")].map((tag) => tag.textContent);
    expect(tags).toContain("Booked 21:00–23:00");
    expect(screen.getByRole("button", { name: "21:00" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /^11:00/ })).toBeNull();
  });
});

describe("what a screen reader is told when it changes", () => {
  it("is the panel's empty box and both lines of the phone's bar", () => {
    open("?d=pc", night("19:45"));
    const live = (element: Element | null) => element?.getAttribute("aria-live");
    expect(live(screen.getByText(messages.book.panelEmpty))).toBe("polite");
    expect(live(document.querySelector("[data-book-bar] .type-picks"))).toBe("polite");
    expect(live(document.querySelector("[data-book-bar] .type-text-strong"))).toBe("polite");
  });
});
