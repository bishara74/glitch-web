import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useSyncExternalStore } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapSnapshot } from "@/features/map/snapshot";
import { refusalReasons } from "@/server/booking/answers";
import messages from "../../../messages/en.json";
import { BookView } from "./BookView";
import type { CreateBookingResult } from "./createBookingTypes";
import { night, snapshot } from "./testing";
import type { Book } from "./useBookingRequest";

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
  cleanup();
  vi.restoreAllMocks();
  replace(null, "", "/");
});

const now = night("19:45");
const t = messages.details;
type Reason = Extract<CreateBookingResult, { ok: false }>["reason"];

const answers = (reason: Reason, stations: string[] = []) =>
  vi.fn<Book>(async () => ({ ok: false, reason, stations }));

function open(book: Book, { onSent = vi.fn(), busy = [] as MapSnapshot["busy"] } = {}) {
  replace(null, "", "/book?d=pc&t=vip&s=20,21");
  const view = (taken: MapSnapshot["busy"]) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <BookView
        snapshot={snapshot(taken)}
        now={now}
        isStale={false}
        staleMinutes={0}
        isOffline={false}
        heading={null}
        book={book}
        onSent={onSent}
      />
    </NextIntlClientProvider>
  );
  const shown = render(view(busy));
  return { onSent, update: (taken: MapSnapshot["busy"]) => shown.rerender(view(taken)) };
}

const panel = () => screen.getByRole("complementary");
const bookButton = () => panel().querySelector("button[aria-busy], button.w-full") as HTMLElement;
const press = () => act(async () => void fireEvent.click(bookButton()));
const said = () => panel().querySelector("[role=status]")?.textContent;
const sentKey = (book: ReturnType<typeof answers>, call: number) =>
  book.mock.calls[call]?.[0].idempotencyKey;

const takenNow = (id: MapSnapshot["busy"][number]["stationId"]): MapSnapshot["busy"] => [
  {
    id: "00000000-0000-4000-8000-000000000009",
    stationId: id,
    from: night("19:00").toISOString(),
    to: night("23:00").toISOString(),
  },
];

const refusals = [...refusalReasons, "too_many_requests", "invalid", "unavailable"] as const;

describe("what Book is told", () => {
  it("sends the choice, and leads to the request when staff have it", async () => {
    const book = vi.fn<Book>(async () => ({ ok: true, id: "abc" }));
    const { onSent } = open(book);
    await press();
    expect(book).toHaveBeenCalledWith({
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      stationIds: ["pc-20", "pc-21"],
      startsAt: expect.stringMatching(/Z$/),
      endsAt: expect.stringMatching(/Z$/),
      controllers: null,
    });
    expect(onSent).toHaveBeenCalledWith("abc");
    expect(location.search).not.toContain("s=");
  });

  it("leaves once, quietly, when the map already shows our own booking", async () => {
    let answer: (result: CreateBookingResult) => void = () => {};
    const seen: string[] = [];
    const onSent = vi.fn(() => seen.push(location.search));
    const { update } = open(
      vi.fn(
        () =>
          new Promise<CreateBookingResult>((done) => {
            answer = done;
          }),
      ),
      { onSent },
    );
    await press();
    update(takenNow("pc-20"));
    await act(async () => answer({ ok: true, id: "abc" }));
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(seen[0]).not.toContain("s=");
    expect(document.body.textContent).not.toMatch(/Someone just took/);
  });

  it.each(["sign_in_needed", "details_needed"] as const)(
    "%s: says that booking opens soon",
    async (reason) => {
      open(answers(reason));
      await press();
      expect(said()).toBe(messages.book.opensSoon);
    },
  );

  it.each(refusals)("%s: has its own sentence, and keeps the choice", async (reason) => {
    open(answers(reason, ["pc-21"]));
    await press();
    const own = t.refused[reason]
      .replace("{stations}", "\u206621\u2069")
      .replaceAll(/\{count, plural, one \{([^}]+)\} other \{[^}]+\}\}/g, "$1");
    expect(said()).toBe(own);
    expect(new URLSearchParams(location.search).get("s")).toBe("20,21");
  });

  it("gives every refusal a different sentence, in both languages", async () => {
    const ar = (await import("../../../messages/ar.json")).default.details.refused;
    for (const words of [t.refused, ar]) {
      expect(Object.keys(words).sort()).toEqual([...refusals].sort());
    }
  });

  it.each(["station_taken", "station_in_use", "station_unavailable"] as const)(
    "%s: shows the named station as taken, until it is removed",
    async (reason) => {
      open(answers(reason, ["pc-21"]));
      await press();
      const chip = screen.getByRole("button", { name: "Remove station 21, taken" });
      expect(bookButton().textContent).toBe(t.removeTakenFirst);
      fireEvent.click(chip);
      expect(said()).toBe("");
      expect(new URLSearchParams(location.search).get("s")).toBe("20");
      expect(bookButton().textContent).toBe(t.bookOneStation);
    },
  );
});

describe("the key of a choice", () => {
  it("is the same for another try after no answer, also when the request holds the seats", async () => {
    const book = answers("unavailable");
    const { update } = open(book);
    await press();
    update(takenNow("pc-20"));
    expect(screen.queryByRole("button", { name: /station .*taken/i })).toBeNull();
    expect(bookButton().getAttribute("aria-disabled")).toBeNull();
    await press();
    expect(sentKey(book, 1)).toBe(sentKey(book, 0));
  });

  it("is the same when the connection is lost on the way", async () => {
    const book = vi.fn<Book>().mockRejectedValue(new TypeError("Failed to fetch"));
    open(book);
    await press();
    expect(said()).toBe(t.refused.unavailable);
    await press();
    expect(book.mock.calls[1]?.[0]).toEqual(book.mock.calls[0]?.[0]);
  });

  it("is new for a changed choice, and the old sentence goes", async () => {
    const book = answers("unavailable");
    open(book);
    await press();
    fireEvent.click(panel().querySelector("[aria-label='Longer']") as HTMLElement);
    expect(said()).toBe("");
    await press();
    expect(sentKey(book, 1)).not.toBe(sentKey(book, 0));
  });

  it("is new after key_reused", async () => {
    const book = answers("key_reused");
    open(book);
    await press();
    await press();
    expect(sentKey(book, 1)).not.toBe(sentKey(book, 0));
  });

  it("sends once for a double press, and calls none of its own seats taken meanwhile", async () => {
    let answer: (result: CreateBookingResult) => void = () => {};
    const book = vi.fn<Book>(() => new Promise((resolve) => (answer = resolve)));
    const { update } = open(book);
    await press();
    await press();
    expect(book).toHaveBeenCalledTimes(1);
    expect(bookButton().textContent).toBe(t.submitting);
    update(takenNow("pc-20"));
    expect(screen.queryByRole("button", { name: /station .*taken/i })).toBeNull();
    expect(screen.queryByText(/No longer free/)).toBeNull();
    await act(async () => answer({ ok: true, id: "abc" }));
  });
});

it("in the sheet, calls nothing taken once the day has no start left", () => {
  replace(null, "", "/book?d=pc&t=vip&s=20,21&day=2026-11-19");
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BookView
        snapshot={snapshot([])}
        now={night("23:45")}
        isStale={false}
        staleMinutes={0}
        isOffline={false}
        heading={null}
        book={answers("unavailable")}
        onSent={() => {}}
      />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.queryByText(/Someone just took/)).toBeNull();
});
