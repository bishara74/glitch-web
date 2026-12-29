import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sampleBookings } from "@/app/[locale]/dev/account/bookings/sample";
import { openSignInEvent } from "@/features/account/openSignIn";
import type { CustomerRequest } from "@/server/booking/customer-request";
import messages from "../../../../messages/en.json";
import { BookingsScreen } from "./BookingsScreen";
import type { BookingsAnswer, Cancel, ReadyBookings } from "./types";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, ...rest }: { href: string }) => <a href={href} {...rest} />,
}));

const t = messages.myBookings;
const refresh = vi.fn();
const reload = vi.fn();
const forget = vi.fn(async () => ({ ok: true }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async () => new Response(null));
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  refresh.mockClear();
  reload.mockClear();
  forget.mockClear();
  forget.mockImplementation(async () => ({ ok: true }));
  window.sessionStorage.clear();
  window.localStorage.clear();
});

const ready = sampleBookings("list") as ReadyBookings;
const ok: Cancel = async () => ({ ok: true });

const view = (answer: BookingsAnswer, cancel: Cancel = ok) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <BookingsScreen
      answer={answer}
      cancel={cancel}
      forget={forget}
      reload={reload}
      refresh={refresh}
      utcOffsetMinutes={null}
    />
  </NextIntlClientProvider>
);

const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const press = async (element: HTMLElement) => {
  await act(async () => void fireEvent.click(element));
};
const cards = () => [...document.querySelectorAll<HTMLElement>("main li[data-state]")];
const codes = () => cards().map((card) => card.querySelector("bdi[dir=ltr]")?.textContent);
const button = (name: string) => screen.getByRole("button", { name });
const buttonIn = (card: number, name: string) =>
  within(cards()[card] as HTMLElement).getByRole("button", { name });
const past = () => press(screen.getByRole("radio", { name: t.past }));
const text = () => document.querySelector("main")?.textContent ?? "";

async function cancelFirst(cancel: Cancel) {
  const rendered = render(view(ready, cancel));
  await press(buttonIn(0, t.cancel));
  await press(within(screen.getByRole("dialog")).getByRole("button", { name: t.cancel }));
  return rendered;
}

describe("the two halves", () => {
  it("upcoming: a card for each, amber only for what is confirmed, a tag only when it is not", () => {
    render(view(ready));
    expect(codes()).toEqual(["K7M2PQ", "R4TX9D"]);
    expect(text()).toContain("Thursday 19 November, 20:00 to 22:00");
    expect(cards()[0]?.querySelector(".bg-amber")).not.toBeNull();
    expect(cards()[1]?.querySelector(".bg-amber")).toBeNull();
    expect(cards()[0]?.textContent).not.toContain(t.tags.waiting);
    expect(cards()[1]?.textContent).toContain(t.tags.waiting);
    expect(
      within(cards()[0] as HTMLElement)
        .getByRole("link")
        .getAttribute("href"),
    ).toBe(`/book/done/${ready.upcoming[0]?.id}`);
    expect(buttonIn(1, t.withdraw)).toBeDefined();
  });

  it("past: newest first, no amber and no cancel", async () => {
    render(view(ready));
    await past();
    expect(codes()).toEqual(["W2NH6C", "H3PZ8G", "B8QJ3F", "M5DK7V"]);
    expect(document.querySelector("main .bg-amber")).toBeNull();
    expect(screen.queryByRole("button", { name: t.cancel })).toBeNull();
    expect(text()).toContain(t.tags.cancelled);
    expect(text()).toContain(t.tags.refused);
    // One that took place has no tag.
    expect(cards()[0]?.dataset.state).toBe("over");
    expect(cards()[0]?.textContent).not.toContain(t.tags.cancelled);
  });

  it("empty: each half says so, and only upcoming offers to book", async () => {
    render(view(sampleBookings("empty")));
    expect(screen.getByText(t.emptyUpcoming)).toBeDefined();
    expect(screen.getByRole("link", { name: t.book }).getAttribute("href")).toBe("/book");
    await past();
    expect(screen.getByText(t.emptyPast)).toBeDefined();
    expect(screen.queryByRole("link", { name: t.book })).toBeNull();
  });
});

describe("a booking that ended", () => {
  const noShow = () => cards().find((card) => card.dataset.state === "no_show") as HTMLElement;

  it("past: a finished one says nothing of its state, one nobody came for says why", async () => {
    render(view(ready));
    await past();
    const finished = cards().find((card) => card.dataset.state === "over") as HTMLElement;
    expect(finished.textContent).not.toContain(t.noShow);
    for (const tag of Object.values(t.tags)) expect(finished.textContent).not.toContain(tag);
    expect(finished.querySelector(".bg-amber")).toBeNull();
    expect(noShow().textContent).toContain(t.tags.no_show);
    expect(noShow().textContent).toContain(t.noShow);
    expect(
      within(noShow())
        .getByRole("link", { name: messages.requestPage.bookAgain })
        .getAttribute("href"),
    ).toBe("/book");
  });

  it("released while the list is open: keeps its place, in its own words, with no cancel", () => {
    const { rerender } = render(view(ready));
    const [first, second] = ready.upcoming as [CustomerRequest, CustomerRequest];
    const released: CustomerRequest = {
      ...first,
      state: "no_show",
      lateMinutes: null,
      cancel: { state: "closed", until: null },
    };
    rerender(
      view({
        ...ready,
        upcoming: [second],
        past: [released, ...ready.past],
        asOf: "2026-11-19T18:16:00.000Z",
      }),
    );
    expect(codes()).toEqual(["K7M2PQ", "R4TX9D"]);
    expect(noShow().textContent).toContain(t.noShow);
    expect(noShow().textContent).not.toContain(t.cantCancel);
    expect(within(noShow()).queryByRole("button")).toBeNull();
    expect(
      within(noShow()).getByRole("link", { name: messages.requestPage.bookAgain }),
    ).toBeDefined();
  });
});

describe("cancelling", () => {
  it("asks first, with the harmless answer first, and keeping sends nothing", async () => {
    const cancel = vi.fn(ok);
    render(view(ready, cancel));
    await press(buttonIn(0, t.cancel));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Cancel your Thursday \u206620:00\u2069 booking?");
    expect(dialog.textContent).toContain(t.askLead);
    const answers = within(dialog).getAllByRole("button");
    expect(answers.map((one) => one.textContent)).toEqual([t.keep, t.cancel]);
    await press(answers[0] as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cancel).not.toHaveBeenCalled();
  });

  it("a waiting request is withdrawn, in its own words", async () => {
    render(view(ready));
    await press(buttonIn(1, t.withdraw));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Withdraw your Friday \u206617:00\u2069 request?");
    await press(within(dialog).getByRole("button", { name: t.withdraw }));
    expect(text()).toContain("request is withdrawn");
    expect(codes()).toEqual(["K7M2PQ"]);
  });

  it("while it is under way the button says so and takes no second press", async () => {
    const cancel = vi.fn(() => new Promise<never>(() => {}));
    await cancelFirst(cancel);
    const busy = button(t.cancelling);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    await press(busy);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("done: the card goes to the past half, it is said, and the keyboard has a place", async () => {
    await cancelFirst(ok);
    expect(codes()).toEqual(["R4TX9D"]);
    const said = screen.getByText(/booking is cancelled/);
    expect(said.closest("[role=status]")).not.toBeNull();
    await pass(0);
    expect(document.activeElement).toBe(said);
    expect(refresh).toHaveBeenCalled();
    await past();
    expect(codes()).toEqual(["K7M2PQ", "W2NH6C", "H3PZ8G", "B8QJ3F", "M5DK7V"]);
    expect(cards()[0]?.dataset.state).toBe("cancelled");
  });

  it.each(["too_late", "not_cancellable", "too_many_requests", "unavailable"] as const)(
    "%s: says it on the card, which stays",
    async (reason) => {
      await cancelFirst(async () => ({ ok: false, reason }));
      const line = t.problems[reason === "unavailable" ? "unknown" : reason];
      expect(cards()[0]?.textContent).toContain(line);
      expect(codes()).toEqual(["K7M2PQ", "R4TX9D"]);
      expect(text()).not.toContain("is cancelled");
      expect(refresh).toHaveBeenCalled();
    },
  );

  it("not_found: the line stays when the next reading has dropped the card", async () => {
    const cancel: Cancel = async () => ({ ok: false, reason: "not_found" });
    const { rerender } = await cancelFirst(cancel);
    rerender(
      view(
        { ...ready, upcoming: ready.upcoming.slice(1), asOf: "2026-11-19T13:36:00.000Z" },
        cancel,
      ),
    );
    expect(screen.getByRole("alert").textContent).toBe(t.problems.not_found);
  });

  it("no answer: says that it is not known, and a second try is offered", async () => {
    const cancel = vi.fn(async (): ReturnType<Cancel> => {
      throw new Error("offline");
    });
    await cancelFirst(cancel);
    expect(cards()[0]?.textContent).toContain(t.problems.unknown);
    await press(buttonIn(0, t.cancel));
    await press(within(screen.getByRole("dialog")).getByRole("button", { name: t.cancel }));
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it("an answer that takes too long is not waited for, and still counts when it comes", async () => {
    let answer: (value: { ok: true }) => void = () => {};
    await cancelFirst(() => new Promise((resolve) => (answer = resolve)));
    await pass(16);
    expect(cards()[0]?.textContent).toContain(t.problems.unknown);
    await act(async () => answer({ ok: true }));
    expect(codes()).toEqual(["R4TX9D"]);
  });

  it("no answer, and the next reading shows it done: says so and moves the card", async () => {
    const lost: Cancel = async () => {
      throw new Error("lost");
    };
    const { rerender } = await cancelFirst(lost);
    const [first, second] = ready.upcoming as [CustomerRequest, CustomerRequest];
    const done = { ...first, state: "cancelled" as const };
    rerender(
      view(
        {
          ...ready,
          upcoming: [second],
          past: [done, ...ready.past],
          asOf: "2026-11-19T13:36:00Z",
        },
        lost,
      ),
    );
    expect(codes()).toEqual(["R4TX9D"]);
    expect(screen.getByText(/booking is cancelled/)).toBeDefined();
    expect(text()).not.toContain(t.problems.unknown);
  });
});

describe("a double tap", () => {
  // `detail` counts the taps of a pointer; the keyboard and a screen reader give none.
  const tap = (element: HTMLElement) =>
    act(async () => void fireEvent.click(element, { detail: 1 }));
  const answer = (name: string) => within(screen.getByRole("dialog")).getByRole("button", { name });

  it.each([
    [0, t.cancel],
    [1, t.withdraw],
  ])("card %i: %s is not answered by a pointer before the question settled", async (card, name) => {
    const cancel = vi.fn(ok);
    render(view(ready, cancel));
    await press(buttonIn(card, name));
    await tap(answer(name));
    expect(cancel).not.toHaveBeenCalled();
    await pass(1);
    await tap(answer(name));
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("a pointer press on the cards is not taken just after the question closed", async () => {
    render(view(ready));
    await press(buttonIn(0, t.cancel));
    await press(answer(t.keep));
    await tap(buttonIn(0, t.cancel));
    expect(screen.queryByRole("dialog")).toBeNull();
    await pass(1);
    await tap(buttonIn(0, t.cancel));
    expect(screen.getByRole("dialog")).toBeDefined();
  });
});

describe("the last 45 minutes", () => {
  const tooLate = "You can't cancel online in the last 45 minutes. Talk to us at the counter.";

  it("disables the button with the reason, and opens no question", async () => {
    render(view(sampleBookings("toolate")));
    const off = button(tooLate);
    expect(off.getAttribute("aria-disabled")).toBe("true");
    await press(off);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a page left open passes it by itself, also under an open question", async () => {
    const cancel = vi.fn(ok);
    // Two seconds before the last minute to cancel tonight's booking.
    render(view({ ...ready, asOf: "2026-11-19T17:14:58.000Z" }, cancel));
    await press(buttonIn(0, t.cancel));
    await pass(4);
    const off = within(screen.getByRole("dialog")).getByRole("button", { name: tooLate });
    await press(off);
    expect(cancel).not.toHaveBeenCalled();
    expect(cards()[0]?.textContent).toContain(tooLate);
  });
});

describe("staying true", () => {
  const later = "2026-11-19T13:36:00.000Z";

  it("asks again every 10 seconds while a request waits, every minute otherwise", async () => {
    const { unmount } = render(view(ready));
    await pass(11);
    expect(refresh).toHaveBeenCalled();
    unmount();
    refresh.mockClear();
    render(view({ ...ready, upcoming: ready.upcoming.slice(0, 1) }));
    await pass(50);
    expect(refresh).not.toHaveBeenCalled();
    await pass(11);
    expect(refresh).toHaveBeenCalled();
  });

  it("a booking that ended elsewhere keeps its place, and a new one joins at the end", async () => {
    const { rerender } = render(view(ready));
    const [first, second] = ready.upcoming as [CustomerRequest, CustomerRequest];
    const gone = { ...first, state: "cancelled" as const };
    const added = { ...second, id: "00000000-0000-4000-8000-000000000009", code: "NEW222" };
    rerender(
      view({ ...ready, upcoming: [added, second], past: [gone, ...ready.past], asOf: later }),
    );
    expect(codes()).toEqual(["K7M2PQ", "R4TX9D", "NEW222"]);
    expect(cards()[0]?.textContent).toContain(t.tags.cancelled);
    await past();
    expect(codes()[0]).toBe("K7M2PQ");
    await press(screen.getByRole("radio", { name: t.upcoming }));
    expect(codes()).toEqual(["NEW222", "R4TX9D"]);
  });

  it("a booking whose time passed leaves upcoming, and a press meant for it is not taken", async () => {
    const { rerender } = render(view(ready));
    const [first, second] = ready.upcoming as [CustomerRequest, CustomerRequest];
    const closed = { state: "closed", until: null } as const;
    rerender(
      view({
        ...ready,
        upcoming: [second],
        past: [{ ...first, cancel: closed }, ...ready.past],
        asOf: later,
      }),
    );
    expect(codes()).toEqual(["R4TX9D"]);
    await press(buttonIn(0, t.withdraw));
    expect(screen.queryByRole("dialog")).toBeNull();
    await pass(1);
    await press(buttonIn(0, t.withdraw));
    expect(screen.getByRole("dialog")).toBeDefined();
    await past();
    expect(codes()[0]).toBe("K7M2PQ");
    expect(cards()[0]?.dataset.state).toBe("confirmed");
    expect(cards()[0]?.querySelector(".bg-amber")).toBeNull();
    expect(within(cards()[0] as HTMLElement).queryByRole("button")).toBeNull();
  });

  it("a reading that fails keeps the list, and says it may be old", () => {
    const { rerender } = render(view(ready));
    rerender(view({ status: "unavailable" }));
    expect(codes()).toEqual(["K7M2PQ", "R4TX9D"]);
    expect(screen.getByText(messages.requestPage.stale)).toBeDefined();
  });

  it("offline: says why, and nothing can be cancelled", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(view(ready));
    expect(screen.getByText(t.offline)).toBeDefined();
    const off = screen.getAllByRole("button", { name: t.needInternet });
    expect(off).toHaveLength(2);
    await press(off[0] as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("who is looking", () => {
  it("a guest is told that only this browser's show, with a way to sign in", async () => {
    const asked = vi.fn();
    document.addEventListener(openSignInEvent, asked);
    render(view(sampleBookings("guest")));
    expect(screen.getByText(t.guestHint)).toBeDefined();
    await press(button(t.signIn));
    expect(asked).toHaveBeenCalled();
    document.removeEventListener(openSignInEvent, asked);
  });

  it("somebody signed in gets no hint", () => {
    render(view(ready));
    expect(screen.queryByText(t.guestHint)).toBeNull();
  });

  it("signed out with nothing to show", () => {
    render(view(sampleBookings("signedout")));
    expect(screen.getByText(t.signedOutTitle)).toBeDefined();
    expect(button(t.signIn)).toBeDefined();
    expect(screen.getByRole("link", { name: t.book })).toBeDefined();
  });

  it("unavailable: a retry that asks again", async () => {
    render(view({ status: "unavailable" }));
    expect(screen.getByText(t.unavailableTitle)).toBeDefined();
    await press(button(messages.requestPage.retry));
    expect(refresh).toHaveBeenCalled();
  });
});

describe("removing from this browser", () => {
  const guest = sampleBookings("guest") as ReadyBookings;
  const open = () => press(button(t.remove));
  const confirm = () =>
    press(within(screen.getByRole("dialog")).getByRole("button", { name: t.removeConfirm }));
  const keepSome = () => {
    window.sessionStorage.setItem("glitch.details-draft", "{}");
    window.sessionStorage.setItem("glitch.unanswered-booking", "{}");
  };
  const kept = () =>
    ["glitch.details-draft", "glitch.unanswered-booking"].map((name) =>
      window.sessionStorage.getItem(name),
    );

  it("is offered to a guest with bookings, once, in both halves", async () => {
    render(view(guest));
    expect(screen.getAllByRole("button", { name: t.remove })).toHaveLength(1);
    expect(button(t.remove).className).not.toContain("bg-amber");
    await past();
    expect(button(t.remove)).toBeDefined();
  });

  it.each([
    ["somebody signed in", ready],
    ["a guest with none", { ...guest, upcoming: [], past: [] }],
    ["signed out", sampleBookings("signedout")],
  ])("is not offered to %s", (_, answer) => {
    render(view(answer));
    expect(screen.queryByRole("button", { name: t.remove })).toBeNull();
  });

  it("asks first: the harmless answer first, and keeping does nothing", async () => {
    render(view(guest));
    await open();
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain(t.removeLead);
    expect(dialog.textContent).toContain(t.removeWaiting);
    const answers = within(dialog).getAllByRole("button");
    expect(answers.map((one) => one.textContent)).toEqual([t.removeKeep, t.removeConfirm]);
    await press(answers[0] as HTMLElement);
    expect(forget).not.toHaveBeenCalled();
  });

  it("says nothing about an answer when no request waits", async () => {
    render(view({ ...guest, upcoming: guest.upcoming.slice(0, 1) }));
    await open();
    expect(screen.getByRole("dialog").textContent).not.toContain(t.removeWaiting);
  });

  it("empties what the tab keeps and loads the page anew", async () => {
    keepSome();
    render(view(guest));
    await open();
    await confirm();
    expect(forget).toHaveBeenCalledTimes(1);
    expect(kept()).toEqual([null, null]);
    expect(reload).toHaveBeenCalled();
  });

  it("the page that comes next says so and takes the keyboard, once", async () => {
    render(view(guest));
    await open();
    await confirm();
    cleanup();
    const { unmount } = render(view(sampleBookings("signedout")));
    expect(document.activeElement?.textContent).toBe(t.removed);
    unmount();
    render(view(sampleBookings("signedout")));
    expect(screen.queryByText(t.removed)).toBeNull();
  });

  it.each([
    ["refused", async () => ({ ok: false })],
    ["lost", async () => Promise.reject(new Error("lost"))],
  ])("%s: says so, empties nothing, and can be tried again", async (_, answer) => {
    forget.mockImplementation(answer);
    keepSome();
    render(view(guest));
    await open();
    await confirm();
    expect(screen.getByText(t.removeFailed)).toBeDefined();
    expect(kept()).toEqual(["{}", "{}"]);
    expect(reload).not.toHaveBeenCalled();
    await pass(1);
    await open();
    await confirm();
    expect(forget).toHaveBeenCalledTimes(2);
  });

  it("while it is under way the button says so", async () => {
    forget.mockImplementation(() => new Promise<never>(() => {}));
    render(view(guest));
    await open();
    await confirm();
    expect(button(t.removing).getAttribute("aria-busy")).toBe("true");
  });

  it("offline, it is off and says why", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(view(guest));
    await press(button(t.removeNeedsInternet));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a double tap neither removes unread nor opens what was underneath", async () => {
    const tap = (name: string) =>
      act(async () => void fireEvent.click(button(name), { detail: 1 }));
    render(view(guest));
    await open();
    await tap(t.removeConfirm);
    expect(forget).not.toHaveBeenCalled();
    await press(button(t.removeKeep));
    await tap(t.remove);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
