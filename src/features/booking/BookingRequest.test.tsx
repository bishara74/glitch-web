import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useSyncExternalStore } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapSnapshot } from "@/features/map/snapshot";
import { refusalReasons } from "@/server/booking/answers";
import messages from "../../../messages/en.json";
import { openSignInEvent } from "@/features/account/openSignIn";
import { keepUnanswered } from "./unanswered";
import { BookView } from "./BookView";
import type { CreateBookingResult } from "./createBookingTypes";
import { night, snapshot } from "./testing";
import type { Book, Find } from "./useBookingRequest";

/* What Next.js takes the address to be. */
const router = vi.hoisted(() => ({ search: "" }));

/* The page's address is the window's, and the page draws again when it changes. */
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
    // As Next.js does it: a call with its own history state changes the address and nothing else.
    const [data, unused, url] = args;
    replace({ __NA: true }, unused, url);
    if ((data as { __NA?: boolean } | null)?.__NA) return;
    router.search = location.search;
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
type Reason = Extract<CreateBookingResult, { ok: false }>["reason"];

const answers = (reason: Reason, stations: string[] = []) =>
  vi.fn<Book>(async () => ({ ok: false, reason, stations }));

const finds = (answer: Awaited<ReturnType<Find>>) => vi.fn<Find>(async () => answer);
const none = finds({ status: "none" });

/** Arrives at an address, as a page load does. */
function arrive(url: string) {
  replace(null, "", url);
  router.search = location.search;
}

function open(
  book: Book,
  {
    onSent = vi.fn(),
    onNeedsDetails = vi.fn(),
    busy = [] as MapSnapshot["busy"],
    find = none as Find,
  } = {},
) {
  arrive("/book?d=pc&t=vip&s=20,21");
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
        find={find}
        onSent={onSent}
        onNeedsDetails={onNeedsDetails}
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

const refusals = [
  ...refusalReasons,
  "too_many_requests",
  "invalid",
  "unavailable",
  "cookies_needed",
] as const;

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
    expect(onSent).toHaveBeenCalledWith("abc", false, false);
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
    "%s: goes to the details screen with the same choice",
    async (reason) => {
      const onNeedsDetails = vi.fn();
      open(answers(reason), { onNeedsDetails });
      await press();
      expect(said()).toBe(t.submitting);
      const [query] = onNeedsDetails.mock.calls[0] ?? [];
      const wanted = new URLSearchParams(query);
      expect(wanted.get("s")).toBe("20,21");
      expect(wanted.get("c")).toBe("2");
      expect(wanted.get("at")).toBe("20:00");
      expect(wanted.get("len")).toBe("60");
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

  it("a request sent signed in: asks the header for the sign-in", async () => {
    keepUnanswered({
      key: crypto.randomUUID(),
      at: Date.now(),
      choice: { stationIds: ["pc-01"], startsAt: "a", endsAt: "b", controllers: null },
    });
    const signedOut = { status: "unavailable" as const, signIn: true as const };
    const asked = vi.fn();
    document.addEventListener(openSignInEvent, asked);
    open(answers("unavailable"), { find: async () => signedOut });
    await press();
    expect(said()).toContain(t.refused.checking_signed_in);
    fireEvent.click(within(panel()).getByRole("button", { name: "Sign in" }));
    expect(asked).toHaveBeenCalledTimes(1);
    document.removeEventListener(openSignInEvent, asked);
  });

  it("request_waiting: opens the one that waits", async () => {
    const { onSent } = open(async () => ({
      ok: false,
      reason: "request_waiting",
      stations: [],
      waitingId: "w1",
    }));
    await press();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Open your request" }));
    });
    await vi.waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(onSent.mock.calls[0]?.[0]).toBe("w1");
  });

  it("gives every refusal a different sentence, in both languages", async () => {
    const ar = (await import("../../../messages/ar.json")).default.details.refused;
    for (const words of [t.refused, ar]) {
      const own = ["checking", "checking_signed_in", "not_arrived", "arrived_earlier"];
      const said = [...refusals, ...own];
      expect(Object.keys(words).sort()).toEqual(said.sort());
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
    const at = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(at);
    const book = answers("unavailable");
    open(book);
    await press();
    clock.mockReturnValue(at + 10_000);
    fireEvent.click(panel().querySelector("[aria-label='Longer']") as HTMLElement);
    expect(said()).toBe("");
    await press();
    clock.mockRestore();
    expect(book).toHaveBeenCalledTimes(2);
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

describe("from ok until the request's page shows", () => {
  const inSheet = () => screen.getByRole("dialog");

  it("holds the panel as it was, and nothing on it can be used", async () => {
    const book = vi.fn<Book>(async () => ({ ok: true, id: "abc" }));
    const { update, onSent } = open(book);
    await press();
    update(takenNow("pc-20"));
    expect(bookButton().textContent).toBe(t.submitting);
    expect(said()).toBe(t.submitting);
    expect(panel().closest("[inert]")).not.toBeNull();
    expect(document.querySelector(".floor-map")?.closest("[inert]")).not.toBeNull();
    expect(screen.queryByText(/No stations yet|No longer free/)).toBeNull();
    await press();
    expect(book).toHaveBeenCalledTimes(1);
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it("holds the sheet open the same way, and Escape does nothing", async () => {
    open(vi.fn<Book>(async () => ({ ok: true, id: "abc" })));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await act(
      async () => void fireEvent.click(inSheet().querySelector("footer button") as HTMLElement),
    );
    expect(inSheet().querySelector("footer button")?.textContent).toBe(t.submitting);
    expect(inSheet().querySelector("footer [role=status]")?.textContent).toBe(t.submitting);
    expect(inSheet().querySelector(".sheet-body")?.hasAttribute("inert")).toBe(true);
    expect(fireEvent.keyDown(inSheet(), { key: "Escape" })).toBe(false);
    fireEvent(inSheet(), new Event("cancel", { cancelable: true }));
    expect(inSheet().hasAttribute("open")).toBe(true);
  });

  it("loads the page from scratch when it has not opened after 10 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { onSent } = open(vi.fn<Book>(async () => ({ ok: true, id: "abc" })));
    await press();
    await act(() => vi.advanceTimersByTimeAsync(9_999));
    expect(onSent).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(onSent).toHaveBeenLastCalledWith("abc", false, true);
    vi.useRealTimers();
  });

  it("shows a fresh map when the browser brings the page back as it was", async () => {
    open(vi.fn<Book>(async () => ({ ok: true, id: "abc" })));
    await press();
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    expect(panel().closest("[inert]")).toBeNull();
  });
});

describe("an earlier request that got no answer", () => {
  const longer = () =>
    fireEvent.click(panel().querySelector("[aria-label='Longer']") as HTMLElement);
  const shorter = () =>
    fireEvent.click(panel().querySelector("[aria-label='Shorter']") as HTMLElement);
  const kept = () => window.sessionStorage.getItem("glitch.unanswered-booking");

  /** Choice A goes out and nobody answers; then the customer changes to choice B. */
  async function unansweredThenChanged(find: Find, second: CreateBookingResult) {
    const book = vi.fn<Book>().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    book.mockResolvedValue(second);
    const { onSent } = open(book, { find });
    await press();
    longer();
    return { book, onSent };
  }

  it("found: opens the earlier request's page, and sends nothing", async () => {
    const find = finds({ status: "found", id: "first" });
    const { book, onSent } = await unansweredThenChanged(find, { ok: true, id: "second" });
    await press();
    expect(find).toHaveBeenCalledWith(sentKey(book as ReturnType<typeof answers>, 0));
    expect(book).toHaveBeenCalledTimes(1);
    expect(onSent).toHaveBeenCalledWith("first", true, false);
    expect(kept()).toBeNull();
  });

  it("none, sooner than 10 seconds: it may still be on its way, so nothing is sent", async () => {
    const at = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(at);
    const { book } = await unansweredThenChanged(none, { ok: true, id: "second" });
    clock.mockReturnValue(at + 9_000);
    await press();
    expect(book).toHaveBeenCalledTimes(1);
    expect(said()).toBe(t.refused.checking);
    clock.mockReturnValue(at + 10_000);
    await press();
    expect(book).toHaveBeenCalledTimes(2);
    clock.mockRestore();
  });

  it("none, later: sends the new choice with a key of its own", async () => {
    const at = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(at);
    const { book, onSent } = await unansweredThenChanged(none, { ok: true, id: "second" });
    clock.mockReturnValue(at + 10_000);
    await press();
    clock.mockRestore();
    expect(book).toHaveBeenCalledTimes(2);
    expect(book.mock.calls[1]?.[0].idempotencyKey).not.toBe(book.mock.calls[0]?.[0].idempotencyKey);
    expect(onSent).toHaveBeenCalledWith("second", false, false);
    expect(kept()).toBeNull();
  });

  it.each(["unavailable", "a lost connection"])(
    "%s: sends nothing, says so, and asks again at the next press",
    async (how) => {
      const find = vi.fn<Find>();
      if (how === "unavailable") find.mockResolvedValueOnce({ status: "unavailable" });
      else find.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      find.mockResolvedValue({ status: "none" });
      const at = Date.now();
      const clock = vi.spyOn(Date, "now").mockReturnValue(at);
      const { book } = await unansweredThenChanged(find, { ok: true, id: "second" });
      clock.mockReturnValue(at + 10_000);
      await press();
      expect(book).toHaveBeenCalledTimes(1);
      expect(said()).toBe(t.refused.checking);
      expect(bookButton().getAttribute("aria-disabled")).toBeNull();
      expect(kept()).not.toBeNull();
      await press();
      expect(book).toHaveBeenCalledTimes(2);
    },
  );

  it("A, B, A: the first choice keeps its key", async () => {
    let now = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const book = answers("unavailable");
    open(book);
    await press();
    longer();
    now += 10_000;
    await press();
    shorter();
    now += 10_000;
    await press();
    clock.mockRestore();
    expect(book).toHaveBeenCalledTimes(3);
    expect(sentKey(book, 1)).not.toBe(sentKey(book, 0));
    expect(sentKey(book, 2)).toBe(sentKey(book, 0));
  });

  it("is still known after a reload, with nothing else kept", async () => {
    const before = answers("unavailable");
    open(before);
    await press();
    expect(Object.keys(window.sessionStorage)).toEqual(["glitch.unanswered-booking"]);
    expect(JSON.parse(kept() ?? "")).toEqual({
      key: sentKey(before, 0),
      at: expect.any(Number),
      choice: {
        stationIds: ["pc-20", "pc-21"],
        startsAt: expect.any(String),
        endsAt: expect.any(String),
        controllers: null,
      },
    });
    cleanup();

    const same = answers("unavailable");
    open(same);
    await press();
    expect(sentKey(same, 0)).toBe(sentKey(before, 0));
    cleanup();

    const find = finds({ status: "found", id: "first" });
    const other = answers("unavailable");
    const { onSent } = open(other, { find });
    longer();
    await press();
    expect(find).toHaveBeenCalledWith(sentKey(before, 0));
    expect(other).not.toHaveBeenCalled();
    expect(onSent).toHaveBeenCalledWith("first", true, false);
  });

  it("stays unanswered when a second try is met signed out", async () => {
    const book = vi.fn<Book>().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    book.mockResolvedValue({ ok: false, reason: "sign_in_needed", stations: [] });
    open(book);
    await press();
    await press();
    expect(kept()).not.toBeNull();
  });
});

it("in the sheet, calls nothing taken once the day has no start left", () => {
  arrive("/book?d=pc&t=vip&s=20,21&day=2026-11-19");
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
        find={none}
        onSent={() => {}}
        onNeedsDetails={() => {}}
      />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.queryByText(/Someone just took/)).toBeNull();
});
