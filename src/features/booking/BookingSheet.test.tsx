import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { type ComponentProps, useSyncExternalStore } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapSnapshot } from "@/features/map/snapshot";
import messages from "../../../messages/en.json";
import { BookingSheet } from "./BookingSheet";
import { BookView } from "./BookView";
import { night, snapshot } from "./testing";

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

/* jsdom has no modal dialogs. Open and closed is all these tests need of them. */
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(() => {
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    replace(...args);
    listeners.forEach((heard) => heard());
  });
});
afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
  vi.restoreAllMocks();
  replace(null, "", "/");
});

const now = night("19:45");
const t = messages.details;

const view = (shown: MapSnapshot, isOffline = false) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <BookView
      snapshot={shown}
      now={now}
      isStale={false}
      staleMinutes={0}
      isOffline={isOffline}
      heading={null}
      book={async () => ({ ok: false, reason: "too_many_requests", stations: [] })}
      find={async () => ({ status: "none" })}
      onSent={() => {}}
      onNeedsDetails={() => {}}
    />
  </NextIntlClientProvider>
);

const booked = (...ids: MapSnapshot["busy"][number]["stationId"][]) =>
  snapshot(
    ids.map((id) => ({
      id,
      stationId: id,
      from: night("20:00").toISOString(),
      to: night("23:00").toISOString(),
    })),
  );

const button = (name: string) => screen.getByRole("button", { name });
const sheet = () => screen.getByRole("dialog");
const inSheet = () => within(sheet());
const address = () => new URLSearchParams(location.search);

async function openSheet(query: string, shown = snapshot([])) {
  replace(null, "", `/book${query}`);
  const drawn = render(view(shown));
  const next = button(messages.book.continue);
  act(() => next.focus());
  await act(async () => fireEvent.click(next));
  return { ...drawn, next };
}

describe("the booking sheet", () => {
  it("shows the stations, the day, the times and the price of what was picked", async () => {
    await openSheet("?d=pc&t=vip&s=20,21,22&at=21:00&len=120");
    const text = sheet().textContent;
    expect(inSheet().getByRole("heading", { name: t.title })).toBeTruthy();
    expect(text).toContain("VIP room 1, ground floor · ₪12 an hour");
    expect(inSheet().getByRole("list", { name: t.yourStations }).textContent).toBe("202122");
    expect(text).toContain("Thursday 19 November");
    expect(text).toContain("21:00 to 23:00");
    expect(text).toContain("₪24 per person");
    expect(text).toContain("₪12 an hour × 2 hours");
    expect(inSheet().getByRole("button", { name: "Book 3 stations" })).toBeTruthy();
    expect(text).not.toContain(t.controllers);
  });

  it("asks about controllers for a console, and keeps the answer", async () => {
    await openSheet("?d=ps5&t=regular&s=P1");
    expect(inSheet().getByRole("button", { name: t.bookConsole })).toBeTruthy();
    fireEvent.click(inSheet().getByRole("button", { name: "4" }));
    fireEvent.click(inSheet().getByRole("button", { name: t.changeStations }));
    await act(async () => fireEvent.click(button(messages.book.continue)));
    expect(inSheet().getByRole("button", { name: "4" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("prices the racing seat for the seat, by the half hour", async () => {
    await openSheet("?d=race&s=R1");
    expect(sheet().textContent).toContain(t.onePlayer);
    expect(sheet().textContent).toContain("₪10 per 30 min");
    fireEvent.click(inSheet().getByRole("button", { name: t.more }));
    fireEvent.click(inSheet().getByRole("button", { name: t.more }));
    expect(sheet().textContent).toContain("1.5 hours");
    expect(sheet().textContent).toContain("₪30");
    expect(sheet().textContent).not.toContain("per person");
    expect(inSheet().getByRole("button", { name: t.bookWheel })).toBeTruthy();
  });

  it("has no button for the whole room", async () => {
    await openSheet("?d=pc&t=vip&s=20");
    expect(sheet().textContent).not.toMatch(/whole room/i);
  });

  it("changes the time in the address", async () => {
    await openSheet("?d=pc&t=vip&s=20");
    fireEvent.click(inSheet().getByRole("button", { name: "22:00" }));
    expect(address().get("at")).toBe("22:00");
    expect(sheet().textContent).toContain("22:00 to 23:00");
  });

  it("closes for Change stations and gives the focus back to Continue", async () => {
    const { next } = await openSheet("?d=pc&t=vip&s=20");
    await act(async () =>
      fireEvent.click(inSheet().getByRole("button", { name: t.changeStations })),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(next);
    expect(address().get("s")).toBe("20");
  });

  it("goes to the day list on the map for Change day", async () => {
    await openSheet("?d=pc&t=vip&s=20");
    await act(async () => fireEvent.click(inSheet().getByRole("button", { name: t.changeDay })));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(document.activeElement?.getAttribute("role")).toBe("option");
  });

  it("says why a press was refused, until it is closed", async () => {
    await openSheet("?d=pc&t=vip&s=20");
    await act(
      async () => void fireEvent.click(inSheet().getByRole("button", { name: t.bookStation })),
    );
    expect(inSheet().getByRole("status").textContent).toBe(t.refused.too_many_requests);
    fireEvent.click(inSheet().getByRole("button", { name: t.changeStations }));
    await act(async () => fireEvent.click(button(messages.book.continue)));
    expect(inSheet().getByRole("status").textContent).toBe("");
  });

  it("says when there is no connection, and does not book", async () => {
    replace(null, "", "/book?d=pc&t=vip&s=20");
    render(view(snapshot([]), true));
    await act(async () => fireEvent.click(button(messages.book.continue)));
    expect(inSheet().getByRole("status").textContent).toBe(messages.book.offline);
    fireEvent.click(inSheet().getByRole("button", { name: t.needInternet }));
    expect(inSheet().getByRole("status").textContent).toBe(messages.book.offline);
  });
});

describe("a station taken while the sheet is open", () => {
  const removeTaken = (label: string) => t.removeTaken.replace("{number}", label);

  it("stays as a hatched chip, strikes the time and can be removed", async () => {
    const { rerender } = await openSheet("?d=pc&t=vip&s=20,21&at=20:00&len=60");
    await act(async () => rerender(view(booked("pc-21"))));

    expect(address().get("s")).toBe("20,21");
    expect(inSheet().getByRole("status").textContent).toContain("Someone just took");
    const time = inSheet().getByRole("button", { name: t.timeTaken.replace("{time}", "20:00") });
    expect(time.getAttribute("aria-disabled")).toBe("true");
    const book = inSheet().getByRole("button", { name: t.removeTakenFirst });
    expect(book.getAttribute("aria-disabled")).toBe("true");

    await act(async () => fireEvent.click(button(removeTaken("21"))));
    expect(address().get("s")).toBe("20");
    expect(document.activeElement).toBe(inSheet().getByRole("list", { name: t.yourStations }));
    expect(inSheet().getByRole("button", { name: t.bookStation })).toBeTruthy();
    expect(inSheet().getByRole("status").textContent).toBe("");
  });

  it("closes the sheet when the last one is removed", async () => {
    const { rerender } = await openSheet("?d=pc&t=vip&s=20");
    await act(async () => rerender(view(booked("pc-20"))));
    await act(async () => fireEvent.click(button(removeTaken("20"))));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves the selection when the sheet closes, and the bar says so", async () => {
    const { rerender } = await openSheet("?d=pc&t=vip&s=20,21");
    await act(async () => rerender(view(booked("pc-21"))));
    await act(async () =>
      fireEvent.click(inSheet().getByRole("button", { name: t.changeStations })),
    );
    expect(address().get("s")).toBe("20");
    expect(document.querySelector("[data-book-bar]")?.textContent).toContain("No longer free");
  });
});

describe("the sheet's states", () => {
  const show = (props: Partial<ComponentProps<typeof BookingSheet>> = {}) =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <BookingSheet
          open
          onClose={() => {}}
          onChangeDay={() => {}}
          returnTo={{ current: null }}
          snapshot={snapshot([])}
          now={now}
          filter={{ device: "pc", tier: "vip" }}
          picks={["pc-20"]}
          day={"2026-11-19" as ComponentProps<typeof BookingSheet>["day"]}
          window={{ start: night("20:00"), end: night("21:00") }}
          taken={[]}
          onRemove={() => {}}
          onTime={() => {}}
          controllers={2}
          onControllers={() => {}}
          onBook={() => {}}
          {...props}
        />
      </NextIntlClientProvider>,
    );

  it("is busy while submitting, and ignores a second press", () => {
    const onBook = vi.fn();
    show({ status: "submitting", onBook });
    const book = inSheet().getByRole("button", { name: t.submitting });
    expect(book.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(book);
    expect(onBook).not.toHaveBeenCalled();
  });

  it("reads out a message above the button", () => {
    show({ message: "You have two bookings coming up." });
    expect(inSheet().getByRole("status").textContent).toBe("You have two bookings coming up.");
  });

  it("waits for the times", () => {
    show({ isLoading: true });
    expect(sheet().textContent).toContain(t.loadingTimes);
    expect(sheet().textContent).not.toContain(t.startsAt);
    expect(sheet().textContent).not.toContain(messages.price.label);
    const book = inSheet().getByRole("button", { name: t.loadingTimes });
    expect(book.getAttribute("aria-disabled")).toBe("true");
  });

  it("says when no time is free that day for the picked stations", () => {
    const full = snapshot([
      {
        id: "all-day",
        stationId: "pc-20",
        from: night("12:00").toISOString(),
        to: night("03:00", 20).toISOString(),
      },
    ]);
    show({ snapshot: full, taken: ["pc-20"] });
    expect(sheet().textContent).toContain(t.noFreeTime);
    expect(inSheet().getByRole("status").textContent).toBe("");
    expect(inSheet().getByRole("button", { name: t.noTimeToBook })).toBeTruthy();
  });

  it("says when the day has no start left", () => {
    show({ window: null });
    expect(sheet().textContent).toContain(t.noTimes);
    expect(inSheet().getByRole("button", { name: t.noTimeToBook })).toBeTruthy();
  });

  it("offers no button while online booking is off", () => {
    const off = snapshot([]);
    off.rules.bookingEnabled = false;
    show({ snapshot: off });
    expect(sheet().textContent).toContain(messages.book.off);
    expect(inSheet().queryByRole("button", { name: t.bookStation })).toBeNull();
  });
});
