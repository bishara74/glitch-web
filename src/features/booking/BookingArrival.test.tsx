import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity, StrictMode, useSyncExternalStore } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import { BookView } from "./BookView";
import type { CreateBookingResult } from "./createBookingTypes";
import { night, snapshot } from "./testing";
import { keepUnanswered, readUnanswered } from "./unanswered";
import type { Book, Find } from "./useBookingRequest";

/* A connection that drops around the press of Book: what the page does on its own. */

const router = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(useSyncExternalStore(listen, () => router.search)),
}));
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/book" }));

const listeners = new Set<() => void>();
const listen = (heard: () => void) => {
  listeners.add(heard);
  return () => listeners.delete(heard);
};
const replace = window.history.replaceState.bind(window.history);
let isOnline = true;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  isOnline = true;
  vi.spyOn(window.navigator, "onLine", "get").mockImplementation(() => isOnline);
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    const [data, unused, url] = args;
    replace({ __NA: true }, unused, url);
    if ((data as { __NA?: boolean } | null)?.__NA) return;
    router.search = location.search;
    listeners.forEach((heard) => heard());
  });
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  replace(null, "", "/");
});

const t = messages.details;
const lines = t.refused;
const found = { status: "found", id: "abc" } as const;
const none = { status: "none" } as const;
const finds = (answer: Awaited<ReturnType<Find>>) => vi.fn<Find>(async () => answer);
const lost = () => vi.fn<Book>().mockRejectedValue(new TypeError("Failed to fetch"));
/** A call that answers when the test says so. */
function hung() {
  const answers: ((result: CreateBookingResult) => void)[] = [];
  const book = vi.fn<Book>(() => new Promise((resolve) => answers.push(resolve)));
  return { book, answer: (result: CreateBookingResult) => act(async () => answers[0]?.(result)) };
}

interface Given {
  book?: Book;
  find?: Find;
  reach?: () => Promise<boolean>;
  url?: string;
  isStrict?: boolean;
}

function open({ book = lost(), find = finds(none), reach, url, isStrict }: Given = {}) {
  replace(null, "", url ?? "/book?d=pc&t=vip&s=20,21&at=20:00&len=60");
  router.search = location.search;
  const onSent = vi.fn();
  const view = (mode: "visible" | "hidden") => {
    const page = (
      <NextIntlClientProvider locale="en" messages={messages}>
        <Activity mode={mode}>
          <BookView
            snapshot={snapshot([])}
            now={night("19:45")}
            isStale={false}
            staleMinutes={0}
            isOffline={!isOnline}
            heading={null}
            book={book}
            find={find}
            reach={reach}
            onSent={onSent}
            onNeedsDetails={vi.fn()}
          />
        </Activity>
      </NextIntlClientProvider>
    );
    return isStrict ? <StrictMode>{page}</StrictMode> : page;
  };
  const shown = render(view("visible"));
  /** As Next.js keeps a page that was left, with its effects undone, and shows it again. */
  const leave = (mode: "visible" | "hidden") => act(async () => shown.rerender(view(mode)));
  return { onSent, book, find, leave, unmount: shown.unmount };
}

const panel = () => screen.getByRole("complementary");
const bookButton = () => panel().querySelector("button[aria-busy], button.w-full") as HTMLElement;
const press = () => act(async () => void fireEvent.click(bookButton()));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const said = () => panel().querySelector("[role=status]")?.textContent ?? "";
const longer = () =>
  act(async () => void fireEvent.click(panel().querySelector("[aria-label='Longer']") as Element));
const comeOnline = () =>
  act(async () => {
    isOnline = true;
    window.dispatchEvent(new Event("online"));
  });
const show = (state: "visible" | "hidden") =>
  act(async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    document.dispatchEvent(new Event("visibilitychange"));
  });
const openIt = () =>
  act(
    async () =>
      void fireEvent.click(within(panel()).getByRole("button", { name: t.signup.openWaiting })),
  );

describe("a Book call that never answers", () => {
  it("counts as unanswered after 15 seconds, and not before", async () => {
    open({ book: hung().book });
    await press();
    await wait(14_999);
    expect(bookButton().textContent).toBe(t.submitting);
    await wait(1);
    expect(said()).toContain(lines.unavailable);
    expect(bookButton().getAttribute("aria-busy")).toBeNull();
    expect(readUnanswered()).not.toBeNull();
  });

  it("still uses an ok that arrives late", async () => {
    const { book, answer } = hung();
    const { onSent } = open({ book });
    await press();
    await wait(15_000);
    await answer({ ok: true, id: "late" });
    expect(onSent).toHaveBeenCalledExactlyOnceWith("late", false, false);
    expect(readUnanswered()).toBeNull();
  });

  it("offers a late ok when something else is being chosen", async () => {
    const { book, answer } = hung();
    const { onSent } = open({ book });
    await press();
    await wait(15_000);
    await longer();
    await answer({ ok: true, id: "late" });
    expect(onSent).not.toHaveBeenCalled();
    expect(said()).toContain(lines.arrived_earlier);
    await openIt();
    expect(onSent).toHaveBeenCalledExactlyOnceWith("late", false, false);
  });

  it("can be pressed again with the same key, and arrives once", async () => {
    const answers: ((result: CreateBookingResult) => void)[] = [];
    const book = vi.fn<Book>(() => new Promise((resolve) => answers.push(resolve)));
    const { onSent } = open({ book });
    await press();
    await press();
    expect(book).toHaveBeenCalledTimes(1);
    await wait(15_000);
    await press();
    expect(book).toHaveBeenCalledTimes(2);
    expect(book.mock.calls[1]?.[0]).toEqual(book.mock.calls[0]?.[0]);
    await act(async () => answers.forEach((done) => done({ ok: true, id: "abc" })));
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
  });
});

describe("looking by itself", () => {
  it("found: opens the page, not as an earlier one", async () => {
    const find = finds(found);
    const { onSent, book } = open({ find });
    await press();
    await wait(5_000);
    expect(find).toHaveBeenCalledWith(expect.stringMatching(/^[0-9a-f-]{36}$/));
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
    expect(book).toHaveBeenCalledTimes(1);
  });

  it("none: believed only 10 seconds after the press, then says so and sends nothing", async () => {
    const { book, onSent } = open();
    await press();
    await wait(5_000);
    expect(said()).toContain(lines.unavailable);
    expect(readUnanswered()).not.toBeNull();
    await wait(10_000);
    expect(said()).toContain(lines.not_arrived);
    expect(readUnanswered()).toBeNull();
    await wait(600_000);
    expect(book).toHaveBeenCalledTimes(1);
    expect(onSent).not.toHaveBeenCalled();
  });

  it("slows down and stops", async () => {
    const find = finds({ status: "unavailable" });
    open({ find });
    await press();
    const calls: number[] = [];
    for (let second = 1; second <= 600; second++) {
      const before = find.mock.calls.length;
      await wait(1_000);
      if (find.mock.calls.length > before) calls.push(second);
    }
    expect(calls).toEqual([5, 15, 30, 60, 120]);
  });

  it("asks when the connection comes back, and when the page does", async () => {
    const find = finds({ status: "unavailable" });
    open({ find });
    await press();
    await wait(600_000);
    find.mockClear();
    await comeOnline();
    expect(find).toHaveBeenCalledTimes(1);
    await show("visible");
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("does not ask while offline or hidden", async () => {
    const find = finds(found);
    open({ find });
    await press();
    isOnline = false;
    await wait(600_000);
    isOnline = true;
    await show("hidden");
    await wait(600_000);
    expect(find).not.toHaveBeenCalled();
  });

  it("leaves a press that is on its way to answer for itself", async () => {
    let look: (answer: Awaited<ReturnType<Find>>) => void = () => {};
    const find = vi.fn<Find>(() => new Promise((resolve) => (look = resolve)));
    const book = vi.fn<Book>().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    book.mockImplementation(() => new Promise(() => {}));
    const { onSent } = open({ book, find });
    await press();
    await wait(5_000);
    await press();
    await act(async () => look(none));
    await wait(10_000);
    expect(bookButton().textContent).toBe(t.submitting);
    expect(readUnanswered()).not.toBeNull();
    expect(onSent).not.toHaveBeenCalled();
  });

  it("after a reload, looks at once and opens what arrived", async () => {
    open();
    await press();
    const stored = readUnanswered();
    cleanup();
    keepUnanswered(stored);
    const { onSent, book } = open({ find: finds(found) });
    await wait(0);
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
    expect(book).not.toHaveBeenCalled();
  });

  it("after a reload, says that nobody knows while it can't look", async () => {
    open();
    await press();
    const stored = readUnanswered();
    cleanup();
    keepUnanswered(stored);
    isOnline = false;
    const find = finds(found);
    const { onSent } = open({ find });
    await wait(0);
    expect(said()).toContain(lines.unavailable);
    await comeOnline();
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
  });

  it("does not pull away somebody who is choosing something different", async () => {
    const find = finds(found);
    const { onSent } = open({ find });
    await press();
    await longer();
    await wait(5_000);
    expect(onSent).not.toHaveBeenCalled();
    expect(said()).toContain(lines.arrived_earlier);
    await wait(600_000);
    expect(find).toHaveBeenCalledTimes(1);
    await openIt();
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
  });

  it("opens it on a page where nothing is chosen", async () => {
    keepUnanswered({
      key: crypto.randomUUID(),
      at: 0,
      choice: { stationIds: ["pc-01"], startsAt: "a", endsAt: "b", controllers: null },
    });
    const { onSent } = open({ find: finds(found), url: "/book" });
    await wait(0);
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
  });
});

describe("ok arrived, then the connection went", () => {
  const ok = () => vi.fn<Book>(async () => ({ ok: true, id: "abc" }));
  const heard = () =>
    screen.getAllByRole("status").filter((each) => each.textContent === t.arrivedOffline);

  it("asks for no page while offline, says so, and opens it when back", async () => {
    const book = vi.fn<Book>(async () => {
      isOnline = false;
      return { ok: true, id: "abc" };
    });
    const { onSent } = open({ book });
    await press();
    await wait(60_000);
    expect(onSent).not.toHaveBeenCalled();
    expect(said()).toContain(t.arrivedOffline);
    expect(bookButton().textContent).toBe(t.waitingForInternet);
    expect(heard().some((each) => !each.closest("[inert]"))).toBe(true);
    // Kept, so that a reload still finds it.
    expect(readUnanswered()).not.toBeNull();
    await comeOnline();
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
    expect(readUnanswered()).toBeNull();
  });

  it("does the same when the device says online and the server can't be reached", async () => {
    const reach = vi.fn<() => Promise<boolean>>(async () => false);
    const { onSent } = open({ book: ok(), reach });
    await press();
    expect(said()).toContain(t.arrivedOffline);
    await wait(3_000);
    expect(reach).toHaveBeenCalledTimes(2);
    expect(onSent).not.toHaveBeenCalled();
    reach.mockResolvedValue(true);
    await wait(5_000);
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
  });

  it("loads the page from scratch only while it can be reached", async () => {
    const { onSent } = open({ book: ok() });
    await press();
    isOnline = false;
    await wait(10_000);
    expect(onSent).toHaveBeenCalledTimes(1);
    await comeOnline();
    expect(onSent).toHaveBeenLastCalledWith("abc", false, false);
  });
});

describe("while a call of this page is still on its way", () => {
  it("never believes that nothing arrived, and keeps the key", async () => {
    const { book, answer } = hung();
    const { onSent } = open({ book });
    await press();
    await wait(20_000);
    expect(said()).toContain(lines.unavailable);
    await wait(600_000);
    await comeOnline();
    expect(said()).not.toContain(lines.not_arrived);
    expect(readUnanswered()).not.toBeNull();
    await answer({ ok: true, id: "late" });
    expect(onSent).toHaveBeenCalledExactlyOnceWith("late", false, false);
  });

  it("sends nothing for a different choice either", async () => {
    const { book } = hung();
    open({ book });
    await press();
    await wait(15_000);
    await longer();
    await press();
    expect(book).toHaveBeenCalledTimes(1);
    expect(said()).toContain(lines.checking);
    expect(readUnanswered()).not.toBeNull();
  });

  it("looks again once the call fails after all", async () => {
    let fail: (error: Error) => void = () => {};
    const book = vi.fn<Book>(() => new Promise((_, reject) => (fail = reject)));
    open({ book });
    await press();
    await wait(600_000);
    await act(async () => fail(new TypeError("Failed to fetch")));
    await wait(5_000);
    expect(said()).toContain(lines.not_arrived);
  });
});

describe("a lookup that takes long", () => {
  function slow() {
    let answer: (result: Awaited<ReturnType<Find>>) => void = () => {};
    const find = vi.fn<Find>(() => new Promise((resolve) => (answer = resolve)));
    return { find, answer: () => act(async () => answer(none)) };
  }

  it("counts the 10 seconds to when it asked", async () => {
    const { find, answer } = slow();
    open({ find });
    await press();
    await wait(11_000);
    await answer();
    expect(said()).not.toContain(lines.not_arrived);
    expect(readUnanswered()).not.toBeNull();
  });

  it("does so at a press for something else too", async () => {
    const { find, answer } = slow();
    const book = lost();
    open({ book, find });
    await press();
    await longer();
    await press();
    await wait(11_000);
    await answer();
    expect(book).toHaveBeenCalledTimes(1);
    expect(said()).toContain(lines.checking);
  });
});

describe("after the page was left", () => {
  it("ignores a late ok, keeps the key, and settles it at the next opening", async () => {
    const { book, answer } = hung();
    const first = open({ book });
    await press();
    first.unmount();
    await answer({ ok: true, id: "late" });
    expect(first.onSent).not.toHaveBeenCalled();
    expect(readUnanswered()).not.toBeNull();
    const { onSent } = open({ find: finds(found) });
    await wait(0);
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
  });

  it("ignores a lookup that was on its way", async () => {
    let answer: (result: Awaited<ReturnType<Find>>) => void = () => {};
    const find = vi.fn<Find>(() => new Promise((resolve) => (answer = resolve)));
    const { onSent, unmount } = open({ find });
    await press();
    await wait(5_000);
    unmount();
    await act(async () => answer(found));
    expect(onSent).not.toHaveBeenCalled();
    expect(readUnanswered()).not.toBeNull();
  });

  it("does not move on when the site answers only then", async () => {
    let reached: (is: boolean) => void = () => {};
    const reach = () => new Promise<boolean>((resolve) => (reached = resolve));
    const book = vi.fn<Book>(async () => ({ ok: true, id: "abc" }));
    const { onSent, unmount } = open({ book, reach });
    await press();
    unmount();
    await act(async () => reached(true));
    expect(onSent).not.toHaveBeenCalled();
    expect(readUnanswered()).not.toBeNull();
  });

  it.each([false, true])("works again when shown again (strict mode %s)", async (isStrict) => {
    const { book, answer } = hung();
    const find = finds({ status: "unavailable" });
    const { onSent, leave } = open({ book, find, isStrict });
    await press();
    await leave("hidden");
    await answer({ ok: true, id: "late" });
    expect(onSent).not.toHaveBeenCalled();
    find.mockResolvedValue(found);
    await leave("visible");
    await wait(0);
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
  });

  it("settles a request whose page never opened because it was left first", async () => {
    let reached: (is: boolean) => void = () => {};
    const reach = vi.fn(() => new Promise<boolean>((resolve) => (reached = resolve)));
    const book = vi.fn<Book>(async () => ({ ok: true, id: "abc" }));
    const { onSent, leave } = open({ book, reach, find: finds(found) });
    await press();
    await leave("hidden");
    await act(async () => reached(true));
    reach.mockResolvedValue(true);
    await leave("visible");
    await wait(0);
    expect(onSent).toHaveBeenCalledExactlyOnceWith("abc", false, false);
  });
});
