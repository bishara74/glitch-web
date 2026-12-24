import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";
import messages from "../../../messages/en.json";
import { DayButton } from "./DayButton";

const days = ["2026-11-19", "2026-11-20", "2026-11-21"] as const;

/* A new list and new functions each time, as when the clock moves. */
const view = () => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <DayButton days={[...days]} day={days[0]} onPick={() => {}} />
  </NextIntlClientProvider>
);

afterEach(cleanup);

describe("the day list", () => {
  it("keeps the focus where the reader moved it when the page draws again", () => {
    const { rerender } = render(view());
    fireEvent.click(screen.getByRole("button", { name: /Booking day/ }));
    const [today, tomorrow] = screen.getAllByRole("option");
    expect(document.activeElement).toBe(today);
    fireEvent.keyDown(today as HTMLElement, { key: "ArrowDown" });
    rerender(view());
    expect(document.activeElement).toBe(tomorrow);
  });

  it("closes on Escape from the day button too", () => {
    render(view());
    const button = screen.getByRole("button", { name: /Booking day/ });
    fireEvent.click(button);
    button.focus();
    fireEvent.keyDown(button, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
