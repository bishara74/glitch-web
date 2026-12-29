import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Activity } from "react";
import { NextIntlClientProvider } from "next-intl";
import type { ComponentProps } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { signInCopy } from "@/features/account/buildSignInCopy";
import messages from "../../../messages/en.json";
import { type DetailsActions, DetailsForm, type DetailsFormProps } from "./DetailsForm";
import type { DetailsResult, DetailsStart, HoldResult } from "./detailsTypes";
import { readDraft } from "./draft";
import { takeBack } from "./ownHold";
import { keepUnanswered, readUnanswered } from "./unanswered";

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
  refresh?: DetailsActions["refresh"];
  whatsapp?: boolean;
}

function open({
  answer = { ok: true, id: "abc" },
  hold = held,
  start,
  signOut,
  refresh,
  whatsapp,
}: Given = {}) {
  const answers = [answer].flat();
  const actions = {
    signOut,
    refresh,
    open: vi.fn<DetailsActions["open"]>(async () => hold),
    close: vi.fn(async () => {}),
    find: vi.fn<DetailsActions["find"]>(async () => ({ status: "none" })),
    book: vi.fn<DetailsActions["book"]>(async () =>
      answers.length > 1 ? (answers.shift() as DetailsResult) : (answers[0] as DetailsResult),
    ),
  };
  const onSent = vi.fn();
  const onBack = vi.fn();
  const view = (more: Partial<DetailsStart> = {}, mode: "visible" | "hidden" = "visible") => (
    <NextIntlClientProvider locale="en" messages={messages}>
      <Activity mode={mode}>
        <DetailsForm
          start={{ signedIn: null, needsLogin: true, ...start, ...more }}
          choice={choice}
          bookingEnabled
          signIn={{
            copy: signInCopy((key) => key),
            whatsappEnabled: whatsapp ?? false,
            captchaSiteKey: "",
          }}
          actions={actions}
          onSent={onSent}
          onBack={onBack}
        />
      </Activity>
    </NextIntlClientProvider>
  );
  const shown = render(view());
  return {
    actions,
    onSent,
    onBack,
    unmount: shown.unmount,
    again: (more?: Partial<DetailsStart>) => shown.rerender(view(more)),
    leave: (mode: "visible" | "hidden") => act(async () => shown.rerender(view({}, mode))),
  };
}

/* The real sheet's part that matters here: it has a form of its own. */
vi.mock("@/features/account/SignInSheet", () => ({
  SignInSheet: (props: { onSuccess: () => void }) => (
    <form data-testid="sheet-form" onSubmit={(e) => e.preventDefault()}>
      <button type="button" onClick={props.onSuccess}>
        signed in
      </button>
    </form>
  ),
}));

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const fill = () => {
  type(words.name, "Rami Khoury");
  type(words.phone, "0599123456");
  type(words.username, "rami_k");
  type(words.password, "secret-pc");
};
/** Nothing on screen, and nothing of anybody left in the tab. */
const expectEmpty = () => {
  for (const label of [words.name, words.phone, words.username, words.password]) {
    expect(field(label).value).toBe("");
  }
  expect(readDraft()).toMatchObject({ name: "", phone: "", username: "" });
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
      JSON.stringify({
        owner: null,
        name: "Typed",
        phone: "",
        whatsapp: true,
        username: "",
        keys: {},
      }),
    );
    open({
      start: {
        signedIn: { id: "rami-id", label: "r@example.test", name: "Acc", phone: "+970599000000" },
      },
    });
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

  it("Not you?: signs out and empties the whole form and its draft", async () => {
    const signedIn = {
      id: "rami-id",
      label: "r@example.test",
      name: "Acc Name",
      phone: "+970599000000",
    };
    const signOut = vi.fn(async () => ({ ok: true }));
    const { again } = open({ start: { signedIn }, signOut });
    await act(async () => {});
    fill();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: words.notYou }));
    });
    again({ signedIn: null });
    expect(signOut).toHaveBeenCalledTimes(1);
    expectEmpty();
    expect(screen.getByRole("button", { name: "Google" })).toBeTruthy();
  });

  it("Not you?: the next person is not held to an unanswered request", async () => {
    const signedIn = {
      id: "rami-id",
      label: "r@example.test",
      name: "Acc Name",
      phone: "+970599000000",
    };
    const signOut = vi.fn(async () => ({ ok: true }));
    open({ start: { signedIn }, signOut, answer: no("unavailable") });
    fill();
    await confirm();
    expect(readUnanswered()).not.toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: words.notYou }));
    });
    expect(readUnanswered()).toBeNull();
    expect(readDraft().keys).toEqual({});
    expect(said()).toBeFalsy();
  });

  it("is asked for again after signing in, and what was typed stays", async () => {
    const { actions } = open({ hold: { ok: false, reason: "address_full", stations: [] } });
    fill();
    await act(async () => {});
    cleanup();
    const signedIn = { id: "rami-id", label: "r@example.test", name: "Acc", phone: "" };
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

describe("once staff have the request", () => {
  const cameBack = Object.assign(new Event("pageshow"), { persisted: true });

  it.each([
    ["a new one", { ok: true, id: "abc" }],
    ["an earlier one", undefined],
  ] as const)("%s: keeps the screen as it is and drops the draft", async (_, answer) => {
    if (!answer) {
      keepUnanswered({
        key: crypto.randomUUID(),
        at: Date.now(),
        choice: { ...choice, stationIds: ["pc-01"] },
      });
    }
    const { actions, onSent } = open({ answer });
    actions.find.mockResolvedValue({ status: "found", id: "old" });
    fill();
    await confirm();
    expect(onSent).toHaveBeenCalled();
    expect(field(words.name).value).toBe("Rami Khoury");
    expect(field(words.password).value).toBe("secret-pc");
    expect(window.sessionStorage.getItem("glitch.details-draft")).toBeNull();
  });

  it.each([
    ["the page is hidden", () => window.dispatchEvent(new Event("pagehide"))],
    ["somebody comes back", () => window.dispatchEvent(cameBack)],
  ])("empties every field once %s", async (_, leave) => {
    open();
    fill();
    await confirm();
    await act(async () => void leave());
    expectEmpty();
  });

  it("empties every field as soon as the page is left, before it shows again", async () => {
    const { leave } = open();
    fill();
    await confirm();
    await leave("hidden");
    expectEmpty();
    await leave("visible");
    expectEmpty();
  });

  it("gives a signed-in customer their own account's details again", async () => {
    const signedIn = {
      id: "rami-id",
      label: "r@example.test",
      name: "Acc Name",
      phone: "+970599000000",
    };
    open({ start: { signedIn } });
    fill();
    await confirm();
    await act(async () => void window.dispatchEvent(cameBack));
    expect(field(words.name).value).toBe("Acc Name");
    expect(field(words.username).value).toBe("");
    expect(field(words.password).value).toBe("");
  });
});

describe("the sign-in sheet", () => {
  it.each([words.emailCode, words.waCode])(
    "%s: its form sends no booking and is outside the details form",
    async (way) => {
      const { actions } = open({ whatsapp: true });
      fill();
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: way })));
      const inner = screen.getByTestId("sheet-form");
      expect(inner.parentElement?.closest("form")).toBeNull();
      await act(async () => void fireEvent.submit(inner));
      expect(actions.book).not.toHaveBeenCalled();
      expect(field(words.name).value).toBe("Rami Khoury");
    },
  );
});

describe("whose draft it is", () => {
  const rami = { id: "rami-id", label: "r@example.test", name: "Rami", phone: "+970599000000" };
  const lina = { id: "lina-id", label: "l@example.test", name: "Lina", phone: "+970599111111" };

  it("saves what was typed, never the account's details", () => {
    open({ start: { signedIn: rami } });
    expect(readDraft()).toMatchObject({ name: "", phone: "" });
    type(words.name, "Typed");
    expect(readDraft()).toMatchObject({ name: "Typed", phone: "" });
  });

  it("keeps a guest's draft through signing in", () => {
    const first = open();
    fill();
    first.unmount();
    open({ start: { signedIn: rami } });
    expect(field(words.name).value).toBe("Rami Khoury");
    expect(field(words.username).value).toBe("rami_k");
  });

  it.each([
    ["somebody else", lina],
    ["signed out", null],
  ] as const)("is not shown to %s on a fresh load", (_, next) => {
    const first = open({ start: { signedIn: rami } });
    fill();
    first.unmount();
    open({ start: { signedIn: next } });
    expect(field(words.name).value).toBe(next?.name ?? "");
    expect(field(words.phone).value).toBe(next?.phone ?? "");
    expect(field(words.username).value).toBe("");
    expect(readDraft()).toMatchObject({ name: "", phone: "", username: "" });
  });

  it.each([
    ["somebody else", lina],
    ["signed out", null],
  ] as const)("is emptied when the open screen turns to %s", (_, next) => {
    const { again } = open({ start: { signedIn: rami } });
    fill();
    again({ signedIn: next });
    expect(field(words.name).value).toBe(next?.name ?? "");
    expect(field(words.username).value).toBe("");
    expect(field(words.password).value).toBe("");
    expect(readDraft()).toMatchObject({ name: "", phone: "", username: "" });
  });
});

describe("a key that was used for another request", () => {
  const reused = { ok: false, reason: "key_reused", stations: [] } satisfies DetailsResult;
  const keyOf = (actions: ReturnType<typeof open>["actions"], call: number) =>
    actions.book.mock.calls[call]?.[0].idempotencyKey;

  async function ask(found: Awaited<ReturnType<DetailsActions["find"]>>) {
    const shown = open({ answer: reused });
    shown.actions.find.mockResolvedValue(found);
    fill();
    await confirm();
    expect(shown.actions.find).toHaveBeenCalledWith(keyOf(shown.actions, 0));
    return shown;
  }

  it("found: goes to that request", async () => {
    const { onSent } = await ask({ status: "found", id: "old" });
    expect(onSent).toHaveBeenCalledWith("old", true, false);
  });

  it.each([
    ["sent signed in", true, "checking_signed_in"],
    ["not known yet", undefined, "checking"],
  ] as const)("%s: says so and keeps the key", async (_, signIn, line) => {
    const { actions } = await ask({ status: "unavailable", signIn });
    expect(said()).toContain(t.refused[line]);
    await confirm();
    expect(keyOf(actions, 1)).toBe(keyOf(actions, 0));
  });

  it("none: says so, and the next press has a new key", async () => {
    const { actions } = await ask({ status: "none" });
    expect(said()).toContain(t.refused.key_reused);
    await confirm();
    expect(keyOf(actions, 1)).not.toBe(keyOf(actions, 0));
  });
});

describe("when the account could not be read", () => {
  const rami = { id: "rami-id", label: "r@example.test", name: "Rami", phone: "+970599000000" };
  const lina = { id: "lina-id", label: "l@example.test", name: "Lina", phone: "+970599111111" };
  const unsure = { signedIn: null, unsure: true } as const;
  const keptByRami = () => {
    const first = open({ start: { signedIn: rami } });
    fill();
    first.unmount();
    return window.sessionStorage.getItem("glitch.details-draft");
  };

  it("neither shows nor changes somebody's draft, and gives it back to its owner", () => {
    const kept = keptByRami();
    const { again } = open({ start: unsure });
    expect(field(words.name).value).toBe("");
    type(words.phone, "0598000000");
    expect(window.sessionStorage.getItem("glitch.details-draft")).toBe(kept);
    again({ signedIn: rami, unsure: undefined });
    expect(field(words.name).value).toBe("Rami Khoury");
    expect(field(words.username).value).toBe("rami_k");
    // Typed on this screen meanwhile: it wins.
    expect(field(words.phone).value).toBe("0598000000");
  });

  it("then somebody else: their own details, and the draft is gone", () => {
    keptByRami();
    const { again } = open({ start: unsure });
    again({ signedIn: lina, unsure: undefined });
    expect(field(words.name).value).toBe("Lina");
    expect(field(words.username).value).toBe("");
    expect(readDraft()).toMatchObject({ name: "", username: "" });
  });

  it("keeps the screen when the same account is unsure for a moment", () => {
    const { again } = open({ start: { signedIn: rami } });
    fill();
    again(unsure);
    expect(field(words.name).value).toBe("Rami Khoury");
    again({ signedIn: rami, unsure: undefined });
    expect(field(words.name).value).toBe("Rami Khoury");
    expect(field(words.password).value).toBe("secret-pc");
  });
});

describe("the account on the screen", () => {
  const rami = { id: "rami-id", label: "r@example.test", name: "Rami", phone: "+970599000000" };

  it.each([
    ["an account", { signedIn: rami }, "rami-id"],
    ["nobody", {}, null],
    ["unsure", { unsure: true as const }, undefined],
  ])("sends %s as it was shown", async (_, start, account) => {
    const { actions } = open({ start });
    fill();
    await confirm();
    expect(actions.book.mock.calls[0]?.[0].account).toBe(account);
  });

  it("account_changed: sends nothing more, reads the page again and drops the key", async () => {
    const refresh = vi.fn();
    const { actions } = open({
      start: { signedIn: rami },
      refresh,
      answer: { ok: false, reason: "account_changed", stations: [] },
    });
    fill();
    await confirm();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(actions.book).toHaveBeenCalledTimes(1);
    expect(actions.find).not.toHaveBeenCalled();
    expect(said()).toContain(t.refused.key_reused);
    expect(readUnanswered()).toBeNull();
    expect(readDraft().keys).toEqual({});
    await confirm();
    const [first, second] = actions.book.mock.calls;
    expect(second?.[0].idempotencyKey).not.toBe(first?.[0].idempotencyKey);
  });
});

describe("the last account that was known", () => {
  const lina = { id: "lina-id", label: "l@example.test", name: "Lina", phone: "+970599111111" };
  const omar = { id: "omar-id", label: "o@example.test", name: "Omar", phone: "+970599222222" };
  const unsure = { signedIn: null, unsure: true } as const;

  it.each([
    ["an account", lina, "lina-id"],
    ["nobody", null, null],
  ])("is sent while unsure: %s", async (_, signedIn, account) => {
    const { actions, again } = open({ start: { signedIn } });
    again(unsure);
    fill();
    await confirm();
    expect(actions.book.mock.calls[0]?.[0].account).toBe(account);
  });

  it("holds nobody: once it can be read the form empties and the next press books", async () => {
    const changed = { ok: false, reason: "account_changed", stations: [] } as const;
    const { actions, onSent, again } = open({
      start: { signedIn: lina },
      answer: [
        { ...changed, stations: [] },
        { ok: true, id: "abc" },
      ],
    });
    fill();
    await confirm();
    again({ signedIn: omar, unsure: undefined });
    expect(field(words.name).value).toBe("Omar");
    fill();
    await confirm();
    expect(actions.book.mock.calls[1]?.[0].account).toBe("omar-id");
    expect(onSent).toHaveBeenCalled();
  });
});

describe("focus after signing in by code", () => {
  const rami = { id: "rami-id", label: "r@example.test", name: "Rami", phone: "+970599000000" };

  it.each([
    ["Not you?", async () => ({ ok: true }), words.notYou],
    ["Confirm, without that", undefined, words.confirm],
  ])("goes to %s", async (_, signOut, name) => {
    const { again } = open({ signOut });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: words.emailCode }));
    });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "signed in" })));
    again({ signedIn: rami });
    expect(document.activeElement).toBe(screen.getByRole("button", { name }));
  });

  it("is not moved by signing in elsewhere", () => {
    const { again } = open({ signOut: async () => ({ ok: true }) });
    again({ signedIn: rami });
    expect(document.activeElement).toBe(document.body);
  });
});

describe("an arrived request that waits for the internet", () => {
  it("shows Back as not usable, and Back does nothing", async () => {
    const { actions, onBack } = open();
    const back = () => screen.getByRole("button", { name: words.back });
    expect(back().getAttribute("aria-disabled")).toBeNull();
    // The connection goes while the answer is on its way.
    actions.book.mockImplementation(async () => {
      vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
      return { ok: true, id: "abc" };
    });
    fill();
    await confirm();
    expect(said()).toContain(t.arrivedOffline);
    expect(back().getAttribute("aria-disabled")).toBe("true");
    await act(async () => void fireEvent.click(back()));
    expect(actions.close).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
  });
});
