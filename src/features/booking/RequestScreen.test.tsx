import { act, cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sampleAnswer, type SampleState } from "@/app/[locale]/dev/book/done/sample";
import type { CustomerRequestAnswer } from "@/server/booking/customer-request";
import arabic from "../../../messages/ar.json";
import messages from "../../../messages/en.json";
import { paymentFor } from "./payment";
import { RequestScreen } from "./RequestScreen";
import { snapshot } from "./testing";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, ...rest }: { href: string }) => <a href={href} {...rest} />,
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async () => new Response(null));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  refresh.mockClear();
});

const t = messages.requestPage;
type Shown = Exclude<SampleState, "loading">;

const view = (answer: CustomerRequestAnswer, isEarlier = false, locale: "ar" | "en" = "en") => (
  <NextIntlClientProvider locale={locale} messages={locale === "ar" ? arabic : messages}>
    <RequestScreen
      answer={answer}
      payment={answer.status === "ready" ? paymentFor(answer.request, snapshot([]).prices) : null}
      utcOffsetMinutes={null}
      header={<header>site header</header>}
      isEarlier={isEarlier}
    />
  </NextIntlClientProvider>
);

const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const chips = () => [...document.querySelectorAll("li[data-state]")];
const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));

const titles: Record<Shown, string> = {
  waiting: t.waitingTitle,
  notime: t.waitingTitle,
  checking: t.waitingTitle,
  confirmed: t.confirmedTitle,
  preparing: t.confirmedTitle,
  atcounter: t.confirmedTitle,
  booked: t.confirmedTitle,
  arrived: t.confirmedTitle,
  noshow: t.no_showTitle,
  racing: t.confirmedTitle,
  refused: t.refusedTitle,
  expired: t.expiredTitle,
  failed: t.failedTitle,
  cancelled: t.cancelledTitle,
  over: t.overTitle,
  notfound: t.notFoundTitle,
  signedout: t.signedOutTitle,
  unavailable: t.unavailableTitle,
};

describe("how a request stands", () => {
  it.each(Object.entries(titles))("%s", (state, expected) => {
    render(view(sampleAnswer(state as Shown)));
    expect(title()).toBe(expected);
    const isAmber = chips().some((chip) => chip.className.includes("bg-amber"));
    expect(isAmber).toBe(titles[state as Shown] === t.confirmedTitle);
  });

  it("waiting: says it is not booked, with the code and until when the seats are kept", () => {
    render(view(sampleAnswer("waiting")));
    const page = document.querySelector("main")?.textContent ?? "";
    expect(page).toContain("Thursday 19 November, 20:00 to 22:00");
    expect(page).toContain("VIP room 1, ground floor");
    expect(page).toContain("K7M2PQ");
    expect(page).toContain("until \u206616:05\u2069");
    expect(page).toContain(t.waitingLead);
    expect(chips()).toHaveLength(3);
    expect(chips()[0]?.className).toContain("cut-edge");
  });

  it("waiting without a time, and after it, promises none", () => {
    const { rerender } = render(view(sampleAnswer("notime")));
    expect(screen.getByText(t.held)).toBeDefined();
    rerender(view(sampleAnswer("checking")));
    expect(screen.getByText(t.checking)).toBeDefined();
  });

  it.each(["booked", "racing"] as const)(
    "%s: what to pay, when being late cancels it, until when to cancel, and no WhatsApp",
    (state) => {
      render(view(sampleAnswer(state)));
      const lines = [...document.querySelectorAll("main ul.type-body li")].map(
        (line) => line.textContent,
      );
      expect(lines).toEqual([
        expect.stringMatching(/^Pay /),
        "If you're more than 15 minutes late, the booking cancels itself.",
        "You can cancel up to 45 minutes before it starts.",
      ]);
      expect(document.querySelector("main")?.textContent).not.toMatch(/WhatsApp/);
    },
  );

  const minutes = [
    [1, "دقيقة", "a minute"],
    [2, "دقيقتين", "2 minutes"],
    [5, "5 دقايق", "5 minutes"],
    [15, "15 دقيقة", "15 minutes"],
    [20, "20 دقيقة", "20 minutes"],
  ] as const;

  it.each(minutes)("late after %i: the number in both languages", (lateMinutes, ar, en) => {
    const answer = sampleAnswer("booked");
    if (answer.status !== "ready") throw new Error("No sample request");
    const late: CustomerRequestAnswer = {
      status: "ready",
      request: { ...answer.request, lateMinutes },
    };
    render(view(late));
    expect(
      screen.getByText(`If you're more than ${en} late, the booking cancels itself.`),
    ).toBeDefined();
    cleanup();
    render(view(late, false, "ar"));
    expect(screen.getByText(`إذا تأخرت أكثر من ${ar}، الحجز بيتلغى لحاله.`)).toBeDefined();
  });

  it("arrived: still booked, with no word about being late or cancelling", () => {
    render(view(sampleAnswer("arrived")));
    const page = document.querySelector("main")?.textContent ?? "";
    expect(page).toMatch(/Pay ₪24/);
    expect(page).not.toMatch(/ late|You can cancel/);
  });

  it("nobody came: says so without blame, and offers a new booking", () => {
    render(view(sampleAnswer("noshow")));
    const page = document.querySelector("main")?.textContent ?? "";
    expect(page).toContain(t.no_showLead);
    expect(page).not.toMatch(/15|strike|Pay /);
    expect(screen.getByRole("link", { name: t.bookAgain }).getAttribute("href")).toBe("/book");
    expect(screen.queryByRole("link", { name: t.myBookings })).toBeNull();
  });

  it.each([
    ["noshow", t.no_showTitle],
    ["over", t.overTitle],
  ] as const)("a booked page turns into %s by itself and says it", async (state, expected) => {
    const { rerender } = render(view(sampleAnswer("booked")));
    await pass(60);
    expect(refresh).toHaveBeenCalled();
    rerender(view(sampleAnswer(state)));
    expect(title()).toBe(expected);
    expect(document.querySelector("main p[role=status]")?.textContent).toBe(expected);
  });

  it("refused: gives the reason and a way to book again", () => {
    render(view(sampleAnswer("refused")));
    expect(document.querySelector("main")?.textContent).toContain(t.reasons.center_closed);
    expect(screen.getByRole("link", { name: t.bookAgain }).getAttribute("href")).toBe("/book");
  });

  it("shows the site's header only where there is no request to show", () => {
    const { rerender } = render(view(sampleAnswer("waiting")));
    expect(screen.getByRole("banner").parentElement?.className).toContain("max-lg:hidden");
    rerender(view(sampleAnswer("signedout")));
    expect(screen.getByRole("banner").parentElement?.className).toBe("");
  });
});

describe("keeping it true", () => {
  const comeBack = (event: Event, on: Window | Document = window) =>
    act(async () => void on.dispatchEvent(event));

  it.each([
    ["seen again", new Event("visibilitychange"), true],
    ["online again", new Event("online"), false],
    ["out of the back cache", new PageTransitionEvent("pageshow", { persisted: true }), false],
  ])("booked, %s: asks at once", async (_name, event, onDocument) => {
    render(view(sampleAnswer("confirmed")));
    await comeBack(event, onDocument ? document : window);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  /* As long as after its end as the screen waits for it to be closed, and `more` seconds. */
  const endedAnswer = (more: number): CustomerRequestAnswer => {
    const answer = sampleAnswer("confirmed");
    if (answer.status !== "ready") throw new Error("No sample request");
    const asOf = new Date(Date.parse(answer.request.endsAt) + more * 1000).toISOString();
    return { status: "ready", request: { ...answer.request, asOf } };
  };

  it("booked, at its end: asks on until the tick has closed it", async () => {
    render(view(endedAnswer(0)));
    await pass(60);
    expect(refresh).toHaveBeenCalled();
  });

  it("booked: stops asking a while after the booking has ended", async () => {
    render(view(endedAnswer(10 * 60)));
    await pass(300);
    await comeBack(new Event("online"));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("booked, back without a line to the server: says that it may be old", async () => {
    render(view(sampleAnswer("confirmed")));
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await comeBack(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(screen.getByText(t.stale)).toBeDefined();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says that the earlier request arrived, when the press was for something else", () => {
    render(view(sampleAnswer("waiting"), true));
    expect(screen.getByText(t.earlier)).toBeDefined();
  });

  it.each([
    ["waiting", 10, true],
    ["expired", 10, false],
    ["expired", 60, true],
    ["confirmed", 60, true],
    ["refused", 120, false],
    ["notfound", 120, false],
    ["signedout", 120, false],
  ] as const)("%s, after %i seconds: asks again %s", async (state, seconds, asks) => {
    render(view(sampleAnswer(state)));
    await pass(seconds);
    expect(refresh.mock.calls.length > 0).toBe(asks);
  });

  it("stops asking about an expired request after half an hour", async () => {
    render(view(sampleAnswer("expired")));
    await pass(31 * 60);
    refresh.mockClear();
    await pass(5 * 60);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks at once when the page comes back", async () => {
    render(view(sampleAnswer("waiting")));
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("says a change aloud, keeps the focus, and shows an expired request confirmed later", () => {
    const { rerender } = render(view(sampleAnswer("waiting")));
    const said = () => document.querySelector("main p[role=status]")?.textContent;
    const link = screen.getByRole("link", { name: t.map });
    link.focus();
    expect(said()).toBe("");
    rerender(view(sampleAnswer("expired")));
    expect(said()).toBe(t.expiredTitle);
    rerender(view(sampleAnswer("confirmed")));
    expect(said()).toBe(t.confirmedTitle);
    expect(document.activeElement).toBe(screen.getByRole("link", { name: t.newBooking }));
  });

  it("keeps what it showed when a later reading fails, and says it may be old", () => {
    const { rerender } = render(view(sampleAnswer("waiting")));
    rerender(view(sampleAnswer("unavailable")));
    expect(title()).toBe(t.waitingTitle);
    expect(screen.getByText(t.stale)).toBeDefined();
  });
});

describe("from a booked request", () => {
  const line = "You can cancel up to 45 minutes before it starts.";

  it("leads to my bookings, and says until when it can be cancelled", () => {
    render(view(sampleAnswer("confirmed")));
    expect(screen.getByRole("link", { name: t.myBookings }).getAttribute("href")).toBe(
      "/account/bookings",
    );
    expect(screen.getByText(line)).toBeDefined();
  });

  it("drops the line when the last minute passes on an open page", async () => {
    const answer = sampleAnswer("confirmed");
    if (answer.status !== "ready") throw new Error("Not a booking");
    // Two seconds before the last minute to cancel.
    const request = { ...answer.request, asOf: "2026-11-19T17:14:58.000Z" };
    render(view({ status: "ready", request }));
    expect(screen.getByText(line)).toBeDefined();
    await pass(4);
    expect(screen.queryByText(line)).toBeNull();
    expect(screen.getByRole("link", { name: t.myBookings })).toBeDefined();
  });

  it("while it waits, leads there too, without amber or the line about cancelling", () => {
    render(view(sampleAnswer("waiting")));
    const link = screen.getByRole("link", { name: t.myBookings });
    expect(link.getAttribute("href")).toBe("/account/bookings");
    expect(link.className).not.toContain("bg-amber");
    expect(screen.getByRole("link", { name: t.map })).toBeDefined();
    expect(screen.queryByText(line)).toBeNull();
  });

  const none = ["refused", "expired", "failed", "cancelled", "over", "noshow"] as const;
  it.each(none)("%s: neither", (state) => {
    render(view(sampleAnswer(state)));
    expect(screen.queryByText(line)).toBeNull();
    expect(screen.queryByRole("link", { name: t.myBookings })).toBeNull();
  });
});
