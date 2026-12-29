import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import {
  requestEmailCode,
  requestWhatsAppCode,
  verifyEmailCode,
  verifyWhatsAppCode,
} from "./actions";
import { signInCopy } from "./buildSignInCopy";
import { SignInSheet } from "./SignInSheet";

const captcha = vi.hoisted(() => ({ ready: true }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/" }));
vi.mock("./actions", () => ({
  signInWithGoogle: vi.fn(),
  requestEmailCode: vi.fn(),
  requestWhatsAppCode: vi.fn(),
  verifyEmailCode: vi.fn(),
  verifyWhatsAppCode: vi.fn(),
}));
vi.mock("./CodeCaptcha", () => ({
  CodeCaptcha: ({ onToken }: { onToken: (token: string) => void }) => {
    useEffect(() => {
      if (captcha.ready) onToken("token");
    }, [onToken]);
    return null;
  },
}));

const t = messages.signIn;
const minute = 60_000;
const hour = 60 * minute;
const email = "player@example.com";
const phone = "+970599000000";
const ways = {
  email: {
    label: t.email,
    typed: email,
    expired: "The code has expired. Enter your email again and we'll send a new one.",
  },
  whatsapp: {
    label: t.phone,
    typed: "0599000000",
    expired: "The code has expired. Enter your number again and we'll send a new one.",
  },
} as const;
type Way = keyof typeof ways;
const { expired } = ways.email;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(() => {
  vi.useFakeTimers();
  captcha.ready = true;
  vi.mocked(requestEmailCode).mockResolvedValue({ ok: true, data: { email, challenge: "c" } });
  vi.mocked(requestWhatsAppCode).mockResolvedValue({ ok: true, data: { phone, challenge: "c" } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

const refused = (code: "code_invalid" | "code_verify_limited") =>
  ({ ok: false, error: { code } }) as const;

function openSheet(way: Way = "email") {
  const onSuccess = vi.fn();
  const view = (open: boolean, visit: number) => (
    <SignInSheet
      open={open}
      visit={visit}
      start={way}
      failed={false}
      whatsappEnabled
      captchaSiteKey="site-key"
      returnTo={{ current: null }}
      onClose={() => {}}
      onSuccess={onSuccess}
      copy={signInCopy((key) => t[key])}
    />
  );
  const shown = render(view(true, 1));
  return {
    onSuccess,
    close: () => shown.rerender(view(false, 1)),
    reopen: () => shown.rerender(view(true, 2)),
  };
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const press = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const address = (way: Way = "email") => screen.getByLabelText<HTMLInputElement>(ways[way].label);
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const alertText = () => screen.queryByRole("alert")?.textContent;
/** The wall clock moves on its own: `performance.now()` and the timers stay where they were. */
const jump = (ms: number) => vi.setSystemTime(Date.now() + ms);
const lookBack = () => act(async () => void document.dispatchEvent(new Event("visibilitychange")));

async function sendCode(way: Way = "email") {
  type(ways[way].label, ways[way].typed);
  await press(t.sendCode);
  expect(screen.getByLabelText(t.code)).toBeInTheDocument();
}

/** Back at the address step, with nothing left of the person who typed it. */
function expectWiped(way: Way = "email") {
  expect(screen.queryByLabelText(t.code)).toBeNull();
  expect(address(way).value).toBe("");
  expect(document.body.innerHTML).not.toContain(email);
  expect(document.body.innerHTML).not.toContain("599000000");
}

describe("a code that runs out", () => {
  it.each(["email", "whatsapp"] as const)(
    "%s: says so at the address step, with the focus on the address",
    async (way) => {
      openSheet(way);
      await sendCode(way);
      await pass(10 * minute - 1000);
      expect(screen.getByLabelText(t.code)).toBeInTheDocument();
      await pass(1000);
      expectWiped(way);
      expect(alertText()).toBe(ways[way].expired);
      expect(address(way)).toHaveFocus();
    },
  );

  it.each([t.verify, t.resend])(
    "says so when %s is pressed before the timer fired",
    async (name) => {
      openSheet();
      await sendCode();
      type(t.code, "123456");
      await pass(2 * minute);
      jump(9 * minute);
      await press(name);
      expectWiped();
      expect(alertText()).toBe(expired);
      expect(address()).toHaveFocus();
      expect(verifyEmailCode).not.toHaveBeenCalled();
      expect(requestEmailCode).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["email", true],
    ["email", false],
    ["whatsapp", true],
  ] as const)(
    "%s: says so when a running check comes back as a wrong code (timer fired: %s)",
    async (way, timerFired) => {
      const verify = way === "email" ? verifyEmailCode : verifyWhatsAppCode;
      let answer: (result: ReturnType<typeof refused>) => void = () => {};
      vi.mocked(verify).mockReturnValue(new Promise((resolve) => (answer = resolve)));
      openSheet(way);
      await sendCode(way);
      type(t.code, "123456");
      await pass(10 * minute - 1000);
      await press(t.verify);
      if (timerFired) await pass(2000);
      else jump(2000);
      await act(async () => answer(refused("code_invalid")));
      expectWiped(way);
      expect(alertText()).toBe(ways[way].expired);
      expect(screen.queryByText(t.codeInvalid)).toBeNull();
    },
  );

  it("still signs in when the running check succeeds, and never calls the code expired", async () => {
    let answer: (result: { ok: true; data: { signedIn: true } }) => void = () => {};
    vi.mocked(verifyEmailCode).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { onSuccess } = openSheet();
    await sendCode();
    await pass(10 * minute - 1000);
    await press(t.verify);
    await pass(2000);
    expect(alertText()).toBeUndefined();
    await act(async () => answer({ ok: true, data: { signedIn: true } }));
    expect(onSuccess).toHaveBeenCalledOnce();
    // The sheet is still on screen while it closes.
    expect(alertText()).toBeUndefined();
  });

  it("keeps the reason when the check of an earlier opening comes back as a wrong code", async () => {
    let answer: (result: ReturnType<typeof refused>) => void = () => {};
    vi.mocked(verifyEmailCode).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const sheet = openSheet();
    await sendCode();
    await pass(10 * minute - 1000);
    await press(t.verify);
    sheet.close();
    sheet.reopen();
    await pass(2000);
    await act(async () => answer(refused("code_invalid")));
    expectWiped();
    expect(alertText()).toBe(expired);
  });

  it("lets another late answer keep its own words", async () => {
    let answer: (result: ReturnType<typeof refused>) => void = () => {};
    vi.mocked(verifyEmailCode).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    openSheet();
    await sendCode();
    await pass(10 * minute - 1000);
    await press(t.verify);
    await pass(2000);
    await act(async () => answer(refused("code_verify_limited")));
    expectWiped();
    expect(alertText()).toBe(t.verifyLimited);
  });

  it("keeps the words for a wrong code while the code is good", async () => {
    vi.mocked(verifyEmailCode).mockResolvedValue(refused("code_invalid"));
    openSheet();
    await sendCode();
    await press(t.verify);
    expect(screen.getByText(t.codeInvalid)).toBeInTheDocument();
    expect(screen.getByLabelText(t.code)).toBeInTheDocument();
  });

  it("says so when the time runs out while a resend waits for the security check", async () => {
    openSheet();
    captcha.ready = false;
    await sendCode();
    await pass(10 * minute - 1000);
    await press(t.resend);
    await pass(40_000);
    expectWiped();
    expect(alertText()).toBe(expired);
    expect(requestEmailCode).toHaveBeenCalledTimes(1);
  });

  it("shows only the new code when a resend under way brings one", async () => {
    openSheet();
    await sendCode();
    let answer: (result: {
      ok: true;
      data: { email: string; challenge: string };
    }) => void = () => {};
    vi.mocked(requestEmailCode).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await pass(10 * minute - 1000);
    await press(t.resend);
    await pass(2000);
    await act(async () => answer({ ok: true, data: { email, challenge: "d" } }));
    expect(screen.getByLabelText(t.code)).toBeInTheDocument();
    expect(alertText()).toBeUndefined();
  });

  it("drops the message on typing", async () => {
    openSheet();
    await sendCode();
    await pass(10 * minute);
    expect(alertText()).toBe(expired);
    type(t.email, "a");
    expect(alertText()).toBeUndefined();
  });

  it("drops the message on sending", async () => {
    openSheet();
    await sendCode();
    await pass(10 * minute);
    expect(alertText()).toBe(expired);
    vi.mocked(requestEmailCode).mockReturnValue(new Promise(() => {}));
    await press(t.sendCode);
    expect(alertText()).toBeUndefined();
  });
});

describe("no message", () => {
  it("when only an address was typed", async () => {
    openSheet();
    type(t.email, email);
    await pass(10 * minute);
    expectWiped();
    expect(alertText()).toBeUndefined();
  });

  it("when only an address was typed and Send is pressed late", async () => {
    openSheet();
    type(t.email, email);
    jump(11 * minute);
    await press(t.sendCode);
    expectWiped();
    expect(alertText()).toBeUndefined();
  });

  it.each([
    ["the timer fired", () => pass(11 * minute)],
    ["the device slept", async () => void jump(11 * minute)],
  ])("when the time ran out while the sheet was closed (%s)", async (_, wait) => {
    const sheet = openSheet();
    await sendCode();
    sheet.close();
    await wait();
    sheet.reopen();
    await pass(0);
    expectWiped();
    expect(alertText()).toBeUndefined();
  });

  it("at the next opening, once it was shown", async () => {
    const sheet = openSheet();
    await sendCode();
    await pass(10 * minute);
    expect(alertText()).toBe(expired);
    sheet.close();
    sheet.reopen();
    expect(alertText()).toBeUndefined();
  });
});

describe("closing the sheet", () => {
  it("wipes a typed address at once", async () => {
    const sheet = openSheet();
    type(t.email, email);
    sheet.close();
    await pass(0);
    expect(document.body.innerHTML).not.toContain(email);
  });

  it("keeps a sent code until its time", async () => {
    const sheet = openSheet();
    await sendCode();
    sheet.close();
    await pass(9 * minute);
    sheet.reopen();
    await pass(0);
    expect(screen.getByLabelText(t.code)).toBeInTheDocument();
    await pass(minute);
    expectWiped();
    expect(alertText()).toBe(expired);
  });
});

describe("a clock that jumps", () => {
  it("set back an hour: the code still ends after ten minutes", async () => {
    openSheet();
    await sendCode();
    jump(-hour);
    await pass(10 * minute);
    expectWiped();
    expect(alertText()).toBe(expired);
  });

  it("set back an hour: a typed address still goes after ten minutes", async () => {
    openSheet();
    type(t.email, email);
    jump(-hour);
    await pass(10 * minute);
    expectWiped();
  });

  it("monotonic clock paused: the code ends when the page is seen again", async () => {
    openSheet();
    await sendCode();
    jump(11 * minute);
    await lookBack();
    expectWiped();
    expect(alertText()).toBe(expired);
  });

  it("a look at the page before the time is over changes nothing", async () => {
    openSheet();
    await sendCode();
    await pass(5 * minute);
    await lookBack();
    expect(screen.getByLabelText(t.code)).toBeInTheDocument();
    await pass(5 * minute);
    expectWiped();
  });

  it.each([
    ["email", 60],
    ["whatsapp", 200],
  ] as const)("%s, set back an hour: resending waits %s seconds", async (way, seconds) => {
    openSheet(way);
    await sendCode(way);
    const label = (left: number) => t.resendCountdown.replace("{seconds}", String(left));
    expect(screen.getByText(label(seconds))).toBeInTheDocument();
    jump(-hour);
    await pass(1000);
    expect(screen.getByText(label(seconds - 1))).toBeInTheDocument();
    await pass((seconds - 1) * 1000);
    await press(t.resend);
    const request = way === "email" ? requestEmailCode : requestWhatsAppCode;
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("one address's countdown goes on when another's ends", async () => {
    const other = "second@example.com";
    openSheet();
    await sendCode();
    await pass(30_000);
    await press(t.changeEmail);
    vi.mocked(requestEmailCode).mockResolvedValue({
      ok: true,
      data: { email: other, challenge: "d" },
    });
    type(t.email, other);
    await press(t.sendCode);
    await pass(31_000);
    expect(screen.getByText(t.resendCountdown.replace("{seconds}", "29"))).toBeInTheDocument();
    await press(t.changeEmail);
    type(t.email, email);
    expect(screen.getByRole("button", { name: t.sendCode })).toBeEnabled();
  });

  it("monotonic clock paused: resending opens when the page is seen again", async () => {
    openSheet();
    await sendCode();
    jump(61_000);
    await lookBack();
    await press(t.resend);
    expect(requestEmailCode).toHaveBeenCalledTimes(2);
  });
});
