import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import ar from "../../../messages/ar.json";
import messages from "../../../messages/en.json";
import type { DecisionResult } from "./decision-result";
import type { BookingRequest, DecidedRequest, RequestsData } from "./requests";
import { RequestsScreen, type Decide } from "./RequestsScreen";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

const start = Date.parse("2026-12-27T12:00:00.000Z");
const at = (minutes: number) => new Date(start + minutes * 60_000).toISOString();

function request(id: string, left: number, more: Partial<BookingRequest> = {}): BookingRequest {
  return {
    id,
    code: `C-${id}`,
    customerName: id,
    customerPhone: "+970599000000",
    phoneVerified: true,
    pausedUntil: null,
    customerLocale: "ar",
    whatsappOptIn: true,
    device: "pc",
    stations: [{ id: "pc-07", label: "07" }],
    zone: { ar: "PC", en: "PC" },
    startsAt: at(300),
    endsAt: at(420),
    controllers: null,
    requestedAt: at(left - 30),
    expiresAt: at(left),
    lookalike: null,
    clash: false,
    ...more,
  };
}

const data = (waiting: BookingRequest[], seconds = 0): RequestsData => ({
  waiting,
  recent: [],
  asOf: at(seconds / 60),
  utcOffsetMinutes: 120,
  liveAt: at(seconds / 60),
});

const tree = (given: RequestsData | null, decide: Decide, refresh?: () => void) => (
  <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Hebron">
    <RequestsScreen words={words} data={given} decide={decide} refresh={refresh} />
  </NextIntlClientProvider>
);

const answers = (result: DecisionResult) =>
  vi.fn<Decide>(() => Promise.resolve<DecisionResult>(result));
const card = (name: string) => screen.getByRole("listitem", { name });
const press = async (name: string | RegExp, detail = 1) =>
  act(async () => {
    // A pointer counts its clicks; Enter and a screen reader send zero.
    fireEvent.click(screen.getByRole("button", { name }), { detail });
  });
const sent = (decide: ReturnType<typeof answers>, call = 0) =>
  Object.fromEntries(decide.mock.calls[call]?.[0] ?? []);

beforeAll(() => {
  // jsdom has the element without its methods.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("the waiting requests", () => {
  it("show who, what and how long is left, the soonest first, with one amber button", () => {
    render(
      tree(
        data([
          request("Lina", 4, { phoneVerified: false }),
          request("Rami", 20, { device: "ps5", controllers: 2 }),
        ]),
        answers("confirmed"),
      ),
    );
    const first = card("Lina");
    expect(within(first).getByText("4:00")).toBeVisible();
    expect(within(first).getByText("Running out of time")).toBeVisible();
    expect(within(first).getByText("Phone not verified")).toBeVisible();
    expect(within(first).getByRole("link")).toHaveAttribute("href", "tel:+970599000000");
    expect(within(card("Rami")).queryByText("Running out of time")).toBeNull();
    expect(within(card("Rami")).getByText(/2 controllers/)).toBeVisible();
    const amber = screen.getAllByRole("button").filter((b) => b.className.includes("bg-amber"));
    expect(amber).toHaveLength(1);
    expect(first).toContainElement(amber[0] ?? null);
    expect(document.title).toBe("(2) Booking requests");
  });

  it("count down, warn in the last five minutes and stop answering at zero", async () => {
    render(tree(data([request("Lina", 6)]), answers("confirmed")));
    expect(screen.getByText("6:00")).toBeVisible();
    await pass(61_000);
    expect(screen.getByText("4:59")).toBeVisible();
    expect(screen.getByText("Running out of time")).toBeVisible();
    await pass(300_000);
    expect(screen.getByText(/checking ggLeap one last time/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Confirm|Refuse/ })).toBeNull();
  });

  it("say when there is nothing, and when it could not be read", () => {
    const { rerender } = render(tree(data([]), answers("confirmed")));
    expect(screen.getByText("No booking requests are waiting right now.")).toBeVisible();
    rerender(tree(null, answers("confirmed")));
    expect(screen.getByText(/What you see may be old/)).toBeVisible();
    cleanup();
    render(tree(null, answers("confirmed")));
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the booking requests.");
  });

  it("are read only offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const decide = answers("confirmed");
    render(tree(data([request("Lina", 20)]), decide));
    const buttons = screen.getAllByRole("button", { name: /Lina's request/ });
    for (const button of buttons) expect(button).toHaveAttribute("aria-disabled", "true");
    await act(async () => void fireEvent.click(buttons[0] as HTMLElement));
    expect(decide).not.toHaveBeenCalled();
  });
});

describe("times, old ggLeap data and requests that ran out", () => {
  it("writes a time as from and to in Arabic, on the card and in the dialog", async () => {
    render(
      <NextIntlClientProvider locale="ar" messages={ar} timeZone="Asia/Hebron">
        <RequestsScreen
          words={words}
          data={data([request("Lina", 20)])}
          decide={answers("refused")}
        />
      </NextIntlClientProvider>,
    );
    // 12:00 UTC plus five hours, at UTC+2.
    expect(screen.getByText("من 19:00 لـ 21:00")).toBeVisible();
    await press(/ارفض طلب/);
    expect(screen.getByRole("dialog")).toHaveTextContent("من 19:00 لـ 21:00");
  });

  it.each([
    ["older than 2 minutes", at(-3)],
    ["missing", null],
  ])("warns when the ggLeap data is %s, and still lets staff confirm", async (_, liveAt) => {
    const decide = answers("confirmed");
    render(tree({ ...data([request("Lina", 20)]), liveAt }, decide));
    expect(screen.getByText("Information from ggLeap is old.")).toBeVisible();
    expect(screen.getByText("Check ggLeap itself before you confirm.")).toBeVisible();
    expect(screen.queryByText(/What you see may be old/)).toBeNull();
    await press("Confirm Lina's request");
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it("warns once two minutes have passed on the open page", async () => {
    render(tree(data([]), answers("confirmed")));
    await pass(119_000);
    expect(screen.queryByText("Information from ggLeap is old.")).toBeNull();
    await pass(2000);
    expect(screen.getByText("Information from ggLeap is old.")).toBeVisible();
  });

  it("lists one past its time without buttons, and does not count it as waiting", () => {
    render(tree(data([request("Lina", -1), request("Rami", 20)]), answers("confirmed")));
    expect(within(card("Lina")).getByText(/checking ggLeap one last time/)).toBeVisible();
    expect(within(card("Lina")).queryByRole("button")).toBeNull();
    expect(screen.getByRole("heading", { name: "Waiting for an answer 1" })).toBeVisible();
    expect(document.title).toBe("(1) Booking requests");
  });

  it("says a request that ran out was confirmed after all", async () => {
    const lina = request("Lina", 20);
    const { rerender } = render(tree(data([lina]), answers("expired")));
    await press("Confirm Lina's request");
    expect(card("Lina")).toHaveTextContent("The request ran out of time.");
    const confirmed: DecidedRequest = {
      id: "Lina",
      code: "C-Lina",
      customerName: "Lina",
      customerPhone: "+970599000000",
      customerLocale: "ar",
      whatsappOptIn: true,
      login: null,
      stationLabels: ["07"],
      startsAt: lina.startsAt,
      endsAt: lina.endsAt,
      outcome: "confirmed",
      refusalReason: null,
      decidedBy: null,
      inGgleap: true,
      decidedAt: at(1),
    };
    rerender(tree({ ...data([], 60), recent: [confirmed] }, answers("expired")));
    expect(card("Lina")).not.toHaveTextContent("ran out");
    expect(card("Lina")).toHaveTextContent("isn't waiting for you any more. Confirmed");
    expect(screen.getByText("Confirmed from ggLeap")).toBeVisible();
  });

  it("shows a cleared request again when it waits once more", async () => {
    const lina = request("Lina", 20);
    const decide = answers("sending");
    const { rerender } = render(tree(data([lina]), decide));
    await press("Confirm Lina's request");
    rerender(tree(data([], 15), decide));
    await press("Clear Lina's request");
    rerender(tree(data([lina], 30), decide));
    expect(screen.getByRole("button", { name: "Confirm Lina's request" })).toBeVisible();
  });
});

describe("answering", () => {
  const results = Object.keys(messages.requestsPage.results) as DecisionResult[];
  const final = [
    "confirmed",
    "sending",
    "failed",
    "refused",
    "in_ggleap",
    "already_decided",
    "expired",
  ];

  it.each(results)("says what %s means where it was pressed, and announces it", async (result) => {
    render(tree(data([request("Lina", 20)]), answers(result)));
    await press("Confirm Lina's request");
    const sentence = messages.requestsPage.results[result];
    expect(within(card("Lina")).getByText(sentence)).toBeVisible();
    const announced = screen.getByText(`Lina: ${sentence}`).parentElement;
    expect(announced).toHaveAttribute("role", "status");
    const still = screen.queryByRole("button", { name: "Confirm Lina's request" });
    expect(still === null).toBe(final.includes(result));
  });

  it("presses once, however often it is pressed", async () => {
    let answer: (result: DecisionResult) => void = () => {};
    const decide = vi.fn<Decide>(() => new Promise((done) => (answer = done)));
    render(tree(data([request("Lina", 20)]), decide));
    await press("Confirm Lina's request");
    await press("Confirm Lina's request");
    await press("Refuse Lina's request");
    expect(decide).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => answer("confirmed"));
  });

  it("treats a call that fails as not known", async () => {
    render(tree(data([request("Lina", 20)]), () => Promise.reject(new Error("offline"))));
    await press("Confirm Lina's request");
    expect(within(card("Lina")).getByText(/We don't know if your answer counted/)).toBeVisible();
  });

  it("refuses only with a reason, in a dialog that names the request", async () => {
    const decide = answers("refused");
    render(tree(data([request("Lina", 20)]), decide));
    await press("Refuse Lina's request");
    const dialog = screen.getByRole("dialog", { name: "Refuse Lina's request?" });
    expect(dialog).toHaveTextContent("C-Lina");
    expect(dialog).toHaveTextContent("The customer sees the reason you choose.");
    await press("Choose a reason first");
    expect(decide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "The center is closed" }));
    await press("Refuse request");
    expect(sent(decide)).toEqual({
      bookingId: "Lina",
      decision: "refuse",
      reason: "center_closed",
    });
  });
});

describe("a booking in ggLeap", () => {
  const asked = () => request("Lina", 20, { lookalike: "gg-1" });

  it.each([
    ["Yes, same: Lina's request", "same"],
    ["No, different: Lina's request", "different"],
  ])("asks instead of confirm and refuse; %s sends the booking", async (button, decision) => {
    const decide = answers("noted");
    render(tree(data([asked()]), decide));
    expect(screen.getByText("Is this the same booking?")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Confirm|Refuse/ })).toBeNull();
    await press(button);
    expect(sent(decide)).toEqual({ bookingId: "Lina", decision, ggleapBooking: "gg-1" });
  });

  it("on somebody else's seat offers only refuse, with the reason chosen", async () => {
    const decide = answers("refused");
    render(tree(data([request("Lina", 20, { clash: true })]), decide));
    expect(screen.getByText(/Somebody else's booking is on one of the seats/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Confirm Lina's request" })).toBeNull();
    await press("Refuse Lina's request");
    expect(screen.getByRole("radio", { name: "Seats not available" })).toBeChecked();
    await press("Refuse request");
    expect(sent(decide)).toMatchObject({ reason: "seats_not_available" });
  });
});

describe("refreshing", () => {
  it("asks every 15 seconds while visible, and at once on coming back", async () => {
    const refresh = vi.fn();
    const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    render(tree(data([]), answers("confirmed"), refresh));
    await pass(15_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    visible.mockReturnValue("hidden");
    await pass(60_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    visible.mockReturnValue("visible");
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("keeps the dialog, the choice and the focus, and announces a new request", async () => {
    const decide = answers("refused");
    const { rerender } = render(tree(data([request("Lina", 20)]), decide));
    await press("Refuse Lina's request");
    const radio = screen.getByRole("radio", { name: "Another reason" });
    fireEvent.click(radio);
    radio.focus();
    rerender(tree(data([request("Lina", 20), request("Rami", 29)], 15), decide));
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(radio).toBeChecked();
    expect(radio).toHaveFocus();
    expect(screen.getByText("New booking request from Rami")).toBeInTheDocument();
    expect(document.title).toBe("(2) Booking requests");
  });

  it("leaves a card where it was when somebody else answered it, until it is cleared", async () => {
    const decide = answers("confirmed");
    const lina = request("Lina", 10);
    const rami = request("Rami", 20);
    const { rerender } = render(tree(data([lina, rami]), decide));
    rerender(tree(data([rami], 15), decide));
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toBe(card("Lina"));
    expect(card("Lina")).toHaveTextContent("isn't waiting for you any more");
    expect(within(card("Lina")).queryByRole("button", { name: /Confirm/ })).toBeNull();
    await press("Clear Lina's request");
    expect(screen.queryByRole("listitem", { name: "Lina" })).toBeNull();
  });

  it("says what is shown may be old when the server can't be reached", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("no network")));
    const refresh = vi.fn();
    const { rerender } = render(tree(data([]), answers("confirmed"), refresh));
    await pass(15_000);
    expect(screen.getByText(/What you see may be old/)).toBeVisible();
    expect(refresh).not.toHaveBeenCalled();
    rerender(tree(data([], 30), answers("confirmed"), refresh));
    expect(screen.queryByText(/What you see may be old/)).toBeNull();
  });

  it("says so too when a refresh brings nothing new", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    render(tree(data([]), answers("confirmed"), vi.fn()));
    await pass(30_000);
    expect(screen.getByText(/What you see may be old/)).toBeVisible();
  });
});

const words = { ar: ar.staffMessage, en: messages.staffMessage };

const decided = (name: string, outcome: DecidedRequest["outcome"]): DecidedRequest => ({
  id: name,
  code: `C-${name}`,
  customerName: name,
  customerPhone: "+970599000000",
  customerLocale: "ar",
  whatsappOptIn: true,
  login: null,
  stationLabels: ["07"],
  startsAt: at(300),
  endsAt: at(420),
  outcome,
  refusalReason: null,
  decidedBy: "Sara",
  inGgleap: false,
  decidedAt: at(1),
});

describe("newer truth", () => {
  it.each([
    ["sending", "failed", "ggLeap refused it"],
    ["noted", "confirmed", "Confirmed"],
    ["unavailable", "confirmed", "Confirmed"],
  ] as const)("replaces %s once the request turns out %s", async (result, outcome, words) => {
    const answer = answers(result);
    const { rerender } = render(tree(data([request("Lina", 20)]), answer));
    await press("Confirm Lina's request");
    const after = { ...data([], 15), recent: [decided("Lina", outcome)] };
    rerender(tree(after, answer));
    expect(card("Lina")).not.toHaveTextContent(messages.requestsPage.results[result]);
    expect(card("Lina")).toHaveTextContent(words);
    // Also when the page then can't be read, or the outcome drops out of the list.
    rerender(tree(null, answer));
    expect(card("Lina")).toHaveTextContent(words);
    rerender(tree(data([], 30), answer));
    expect(card("Lina")).toHaveTextContent(words);
  });

  it("gives the buttons back to an answered request that waits again", async () => {
    const answer = answers("already_decided");
    const { rerender } = render(tree(data([request("Lina", 20)]), answer));
    await press("Confirm Lina's request");
    rerender(tree(data([request("Lina", 20)], 15), answer));
    expect(screen.getByRole("button", { name: "Confirm Lina's request" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Waiting for an answer 1" })).toBeVisible();
    expect(card("Lina")).not.toHaveTextContent("Somebody answered");
  });
});

describe("nothing moves under a thumb", () => {
  const amber = () =>
    screen.getAllByRole("button").filter((button) => button.className.includes("bg-amber"));
  const names = () =>
    screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);

  it("keeps a card's height when it is answered", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.querySelector("a") ? 422 : 208;
    });
    render(tree(data([request("Lina", 20)]), answers("confirmed")));
    await press("Confirm Lina's request");
    expect(card("Lina").style.minHeight).toBe("422px");
  });

  it("puts every bar that can appear later after the list", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(tree({ ...data([request("Lina", 20)]), liveAt: null }, answers("confirmed")));
    for (const words of [/You're offline\. You can look/, "Information from ggLeap is old."]) {
      const bar = screen.getByText(words);
      expect(card("Lina").compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
        0,
      );
    }
  });

  it("keeps the order the cards were first seen in, and moves only the amber", () => {
    const [lina, rami] = [request("Lina", 10), request("Rami", 20)];
    const answer = answers("confirmed");
    const { rerender } = render(tree(data([lina, rami]), answer));
    const later = { ...lina, expiresAt: at(30) };
    rerender(tree(data([request("Sami", 5), rami, later], 15), answer));
    expect(names()).toEqual(["Lina", "Rami", "Sami"]);
    expect(amber()).toHaveLength(1);
    expect(card("Sami")).toContainElement(amber()[0] ?? null);
  });

  it("keeps Refuse in its place on a clash, and ignores a press for a moment", async () => {
    const answer = answers("confirmed");
    const { rerender } = render(tree(data([request("Lina", 20)]), answer));
    const refuse = screen.getByRole("button", { name: "Refuse Lina's request" });
    rerender(tree(data([request("Lina", 20, { clash: true })], 15), answer));
    expect(screen.getByRole("button", { name: "Refuse Lina's request" })).toBe(refuse);
    expect(screen.queryByRole("button", { name: "Confirm Lina's request" })).toBeNull();
    expect(refuse).not.toHaveAttribute("aria-disabled");
    await press("Refuse Lina's request");
    expect(screen.queryByRole("dialog")).toBeNull();
    await pass(700);
    await press("Refuse Lina's request");
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("ignores Yes for a moment when it took the place of Confirm", async () => {
    const answer = answers("confirmed");
    const { rerender } = render(tree(data([request("Lina", 20)]), answer));
    rerender(tree(data([request("Lina", 20, { lookalike: "gg-1" })], 15), answer));
    await press("Yes, same: Lina's request");
    expect(answer).not.toHaveBeenCalled();
    await pass(700);
    await press("Yes, same: Lina's request");
    expect(answer).toHaveBeenCalledTimes(1);
  });
});

describe("a press without a pointer", () => {
  const focus = (name: string) => {
    act(() => screen.getByRole("button", { name }).focus());
  };

  it("goes through at once when the focused button still means the same", async () => {
    const answer = answers("confirmed");
    const { rerender } = render(tree(data([request("Lina", 20)]), answer));
    focus("Refuse Lina's request");
    rerender(tree(data([request("Lina", 20, { clash: true })], 15), answer));
    await press("Refuse Lina's request", 0);
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("says what the focused button means now before it acts", async () => {
    const answer = answers("confirmed");
    const { rerender } = render(tree(data([request("Lina", 20, { lookalike: "gg-1" })]), answer));
    focus("Yes, same: Lina's request");
    rerender(tree(data([request("Lina", 20, { lookalike: "gg-2" })], 15), answer));
    await press("Yes, same: Lina's request", 0);
    expect(answer).not.toHaveBeenCalled();
    expect(screen.getByText(/This button changed.*Yes, same: Lina's request/)).toBeInTheDocument();
    await press("Yes, same: Lina's request", 0);
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it("says it too when a screen reader presses a button that just appeared", async () => {
    const answer = answers("confirmed");
    const { rerender } = render(tree(data([request("Lina", 20)]), answer));
    rerender(tree(data([request("Lina", 20, { lookalike: "gg-1" })], 15), answer));
    await press("Yes, same: Lina's request", 0);
    expect(answer).not.toHaveBeenCalled();
    expect(screen.getByText(/This button changed/)).toBeInTheDocument();
  });
});

describe("after the phone slept", () => {
  it("counts the time the phone's own clock saw pass", () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance", "Date"] });
    render(tree(data([request("Lina", 20)]), answers("confirmed")));
    // Only the wall clock went on.
    vi.setSystemTime(Date.now() + 10 * 60_000);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(screen.getByText("10:00")).toBeVisible();
  });
});

describe("the dialog's title", () => {
  it("keeps the name apart from the sentence, without its direction marks", async () => {
    render(tree(data([request("\u202eLina", 20)]), answers("refused")));
    await press(/Refuse .* request/);
    const title = within(screen.getByRole("dialog")).getByRole("heading");
    expect(title.querySelector("bdi")?.textContent).toBe("Lina");
  });
});
