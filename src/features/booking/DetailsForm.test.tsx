import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ComponentProps } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { signInCopy } from "@/features/account/buildSignInCopy";
import messages from "../../../messages/en.json";
import { type DetailsActions, DetailsForm, type DetailsFormProps } from "./DetailsForm";
import type { DetailsResult, DetailsStart, HoldResult } from "./detailsTypes";
import { readDraft } from "./draft";
import { takeBack } from "./ownHold";
import { keepUnanswered } from "./unanswered";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, ...rest }: ComponentProps<"a">) => <a href={href} {...rest} />,
  usePathname: () => "/book/signup",
}));
vi.mock("@/features/account/actions", () => ({
  signInWithGoogle: vi.fn(),
  sendCode: vi.fn(),
  verifyCode: vi.fn(),
}));

const t = messages.details;
const words = t.signup;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

const choice = {
  stationIds: ["pc-20", "pc-21"],
  startsAt: "2026-11-19T18:00:00.000Z",
  endsAt: "2026-11-19T20:00:00.000Z",
  controllers: null,
} satisfies DetailsFormProps["choice"];

const held: HoldResult = { ok: true, expiresAt: "2026-11-19T20:00:00.000Z" };
const no = (reason: "too_many_requests" | "unavailable" | "address_full") =>
  ({ ok: false, reason, stations: [] }) satisfies DetailsResult;

interface Given {
  answer?: DetailsResult | DetailsResult[];
  hold?: HoldResult;
  start?: Partial<DetailsStart>;
  signOut?: DetailsActions["signOut"];
}

function open({ answer = { ok: true, id: "abc" }, hold = held, start, signOut }: Given = {}) {
  const answers = [answer].flat();
  const actions = {
    signOut,
    open: vi.fn<DetailsActions["open"]>(async () => hold),
    close: vi.fn(async () => {}),
    find: vi.fn<DetailsActions["find"]>(async () => ({ status: "none" })),
    book: vi.fn<DetailsActions["book"]>(async () =>
      answers.length > 1 ? (answers.shift() as DetailsResult) : (answers[0] as DetailsResult),
    ),
  };
  const onSent = vi.fn();
  const onBack = vi.fn();
  const view = (more: Partial<DetailsStart> = {}) => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <DetailsForm
        start={{ signedIn: null, needsLogin: true, ...start, ...more }}
        choice={choice}
        bookingEnabled
        signIn={{
          copy: signInCopy((key) => key),
          whatsappEnabled: false,
          captchaSiteKey: "",
        }}
        actions={actions}
        onSent={onSent}
        onBack={onBack}
      />
    </NextIntlClientProvider>
  );
  const shown = render(view());
  return {
    actions,
    onSent,
    onBack,
    unmount: shown.unmount,
    again: (more?: Partial<DetailsStart>) => shown.rerender(view(more)),
  };
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const fill = () => {
  type(words.name, "Rami Khoury");
  type(words.phone, "0599123456");
  type(words.username, "rami_k");
  type(words.password, "secret-pc");
};
const confirm = () =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name: words.confirm })));
const said = () => document.querySelector("footer [role=status]")?.textContent;

describe("the form", () => {
  it("names every mistake, takes the keyboard to the first and sends nothing", async () => {
    const { actions } = open();
    await confirm();
    for (const error of [words.nameError, words.phoneError, words.usernameError]) {
      expect(screen.getByText(error)).toBeTruthy();
    }
    expect(screen.getByText(words.passwordError)).toBeTruthy();
    expect(document.activeElement).toBe(field(words.name));
    type(words.name, "R");
    expect(screen.queryByText(words.nameError)).toBeNull();
    expect(actions.book).not.toHaveBeenCalled();
  });

  it("sends what was typed, and hands over to the request's page", async () => {
    const { actions, onSent } = open();
    fill();
    await confirm();
    expect(actions.book).toHaveBeenCalledWith(
      expect.objectContaining({
        ...choice,
        name: "Rami Khoury",
        phone: "0599123456",
        whatsapp: true,
        locale: "en",
        login: { username: "rami_k", password: "secret-pc" },
      }),
    );
    expect(onSent).toHaveBeenCalledWith("abc", false, false);
    expect(window.sessionStorage.getItem("glitch.details-draft")).toBeNull();
  });

  it("asks for no PC login from who has one", async () => {
    const { actions } = open({ start: { needsLogin: false } });
    expect(screen.queryByLabelText(words.username)).toBeNull();
    type(words.name, "Rami");
    type(words.phone, "0599123456");
    await confirm();
    expect(actions.book).toHaveBeenCalledWith(expect.objectContaining({ login: null }));
  });

  it("keeps everything but the password in the tab", () => {
    const first = open();
    fill();
    fireEvent.click(screen.getByLabelText(words.whatsapp));
    expect(window.sessionStorage.getItem("glitch.details-draft")).not.toContain("secret-pc");
    first.unmount();
    open();
    expect(field(words.name).value).toBe("Rami Khoury");
    expect(field(words.phone).value).toBe("0599123456");
    expect(field(words.username).value).toBe("rami_k");
    expect(field(words.password).value).toBe("");
    expect(readDraft().whatsapp).toBe(false);
  });

  it("is one row when signed in, with name and phone filled in where empty", () => {
    window.sessionStorage.setItem(
      "glitch.details-draft",
      JSON.stringify({ name: "Typed", phone: "", whatsapp: true, username: "", keys: {} }),
    );
    open({ start: { signedIn: { label: "r@example.test", name: "Acc", phone: "+970599000000" } } });
    expect(screen.getByText("r@example.test")).toBeTruthy();
    expect(screen.queryByText(words.signInTitle)).toBeNull();
    expect(field(words.name).value).toBe("Typed");
    expect(field(words.phone).value).toBe("+970599000000");
  });
});

describe("what Confirm is told", () => {
  it.each(["too_many_requests", "address_full"] as const)("%s: says so and stays", async (r) => {
    const { onSent } = open({ answer: no(r) });
    fill();
    await confirm();
    expect(said()).toContain(t.refused[r]);
    expect(field(words.name).value).toBe("Rami Khoury");
    expect(onSent).not.toHaveBeenCalled();
  });

  it("request_waiting: opens the one that waits", async () => {
    open({ answer: { ok: false, reason: "request_waiting", stations: [], waitingId: "w1" } });
    fill();
    await confirm();
    expect(said()).toContain(t.refused.request_waiting);
    expect(screen.getByRole("link", { name: words.openWaiting }).getAttribute("href")).toBe(
      "/book/done/w1",
    );
  });

  it("unavailable: a second press uses the same key, also after coming again", async () => {
    const first = open({ answer: no("unavailable") });
    fill();
    await confirm();
    const key = first.actions.book.mock.calls[0]?.[0].idempotencyKey;
    first.unmount();
    const second = open();
    type(words.password, "secret-pc");
    await confirm();
    expect(second.actions.book.mock.calls[0]?.[0].idempotencyKey).toBe(key);
  });

  it("invalid_details: marks the server's fields", async () => {
    open({
      answer: { ok: false, reason: "invalid_details", fields: ["phone"], stations: [] },
    });
    fill();
    await confirm();
    expect(screen.getByText(words.phoneError)).toBeTruthy();
    expect(document.activeElement).toBe(field(words.phone));
  });

  it("station_taken: lets the hold go and goes back to the map with those seats", async () => {
    const { actions, onBack } = open({
      answer: { ok: false, reason: "station_taken", stations: ["pc-21"] },
    });
    fill();
    await confirm();
    expect(actions.close).toHaveBeenCalled();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(takeBack()).toMatchObject({ sheet: true, taken: ["pc-21"] });
  });
});

describe("the hold", () => {
  it("is taken on opening and let go on leaving", async () => {
    const { actions, unmount } = open();
    await act(async () => {});
    expect(actions.open).toHaveBeenCalledWith(choice);
    unmount();
    expect(actions.close).toHaveBeenCalled();
  });

  it("address_full on opening: says so, and keeps the form and the sign-in", async () => {
    open({ hold: { ok: false, reason: "address_full", stations: [] } });
    await act(async () => {});
    expect(said()).toContain(t.refused.address_full);
    expect(field(words.name)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: words.signInTitle }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Google" }));
  });

  it("cookies_needed on opening: says so above Confirm and keeps the form", async () => {
    open({ hold: { ok: false, reason: "cookies_needed", stations: [] } });
    await act(async () => {});
    expect(said()).toContain(t.refused.cookies_needed);
    expect(field(words.name)).toBeTruthy();
    expect(screen.getByRole("button", { name: words.confirm })).toBeTruthy();
  });

  it("a request sent signed in: a signed-out customer is offered the sign-in", async () => {
    keepUnanswered({
      key: crypto.randomUUID(),
      at: Date.now(),
      choice: { ...choice, stationIds: ["pc-01"] },
    });
    const { actions } = open();
    const signedOut = { status: "unavailable" as const, signIn: true as const };
    actions.find.mockResolvedValue(signedOut);
    fill();
    await confirm();
    expect(said()).toContain(t.refused.checking_signed_in);
    expect(screen.getByRole("button", { name: words.signInTitle })).toBeTruthy();
    expect(actions.book).not.toHaveBeenCalled();
  });

  it("Not you?: signs out, keeps what was typed and drops what came from the account", async () => {
    const signedIn = { label: "r@example.test", name: "Acc Name", phone: "+970599000000" };
    const signOut = vi.fn(async () => ({ ok: true }));
    const { again } = open({ start: { signedIn }, signOut });
    await act(async () => {});
    type(words.phone, "0599123456");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: words.notYou }));
    });
    again({ signedIn: null });
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(field(words.name).value).toBe("");
    expect(field(words.phone).value).toBe("0599123456");
    expect(screen.getByRole("button", { name: "Google" })).toBeTruthy();
    expect(readDraft().name).toBe("");
  });

  it("is asked for again after signing in, and what was typed stays", async () => {
    const { actions } = open({ hold: { ok: false, reason: "address_full", stations: [] } });
    fill();
    await act(async () => {});
    cleanup();
    const signedIn = { label: "r@example.test", name: "Acc", phone: "" };
    const again = open({ start: { signedIn } });
    await act(async () => {});
    expect(actions.open).toHaveBeenCalledTimes(1);
    expect(again.actions.open).toHaveBeenCalledTimes(1);
    expect(field(words.name).value).toBe("Rami Khoury");
  });

  it("back: lets it go and goes to the map with the sheet", async () => {
    const { actions, onBack } = open();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: words.back })));
    expect(actions.close).toHaveBeenCalled();
    expect(onBack).toHaveBeenCalled();
    expect(takeBack()).toMatchObject({ sheet: true, taken: [] });
  });
});
