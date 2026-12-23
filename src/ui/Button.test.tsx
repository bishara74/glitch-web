import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button, IconButton } from "./Button";

afterEach(cleanup);

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

describe("Button", () => {
  it("sends once when it is pressed twice", async () => {
    const send = vi.fn();
    function Booking() {
      const [busy, setBusy] = useState(false);
      return (
        <Button
          busy={busy}
          onClick={() => {
            send();
            setBusy(true);
          }}
        >
          Book
        </Button>
      );
    }
    render(<Booking />);
    const button = screen.getByRole("button", { name: "Book" });
    await userEvent.dblClick(button);
    await userEvent.keyboard("{Enter} ");
    expect(send).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveAccessibleName("Book");
    expect(button).toHaveFocus();
  });

  it("does not send a form again while it is busy, also with Enter in a field", async () => {
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
    const form = (busy: boolean) => (
      <form onSubmit={submit}>
        <input aria-label="Name" />
        <Button type="submit" busy={busy}>
          Save
        </Button>
      </form>
    );
    const { rerender } = render(form(false));
    await userEvent.type(screen.getByLabelText("Name"), "{Enter}");
    expect(submit).toHaveBeenCalledTimes(1);
    rerender(form(true));
    await userEvent.type(screen.getByLabelText("Name"), "{Enter}");
    await userEvent.click(screen.getByRole("button"));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("becomes busy by itself while a form's action runs", async () => {
    let finish = () => {};
    const action = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(
      <form action={action}>
        <Button type="submit">Save</Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    await userEvent.click(button);
    expect(action).toHaveBeenCalledTimes(1);
    finish();
    await vi.waitFor(() => expect(button).not.toHaveAttribute("aria-busy"));
  });

  it("says why it cannot be used, and can still be reached", async () => {
    const book = vi.fn();
    render(
      <Button unavailable="Pick a station first" onClick={book}>
        Continue
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Pick a station first" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.tab();
    expect(button).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(book).not.toHaveBeenCalled();
  });

  it("names a button that only shows an icon", () => {
    render(<IconButton label="Back" icon={<svg aria-hidden="true" />} />);
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  });
});
