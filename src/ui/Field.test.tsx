import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Field } from "./Field";

afterEach(cleanup);

describe("Field", () => {
  it("ties the label and the hint to the input", () => {
    render(<Field label="PC password" hint="6 characters or more" />);
    const input = screen.getByLabelText("PC password");
    expect(input).toHaveAccessibleDescription("6 characters or more");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("announces an error in a region that was there before, and describes the input with it", () => {
    const { container, rerender } = render(<Field label="Mobile" hint="For WhatsApp" />);
    const region = container.querySelector("[aria-live=polite]");
    expect(region).toBeEmptyDOMElement();

    rerender(<Field label="Mobile" hint="For WhatsApp" error="Enter a valid number." />);
    const input = screen.getByLabelText("Mobile");
    expect(container.querySelector("[aria-live=polite]")).toBe(region);
    expect(region).toHaveTextContent("Enter a valid number.");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription("Enter a valid number. For WhatsApp");

    rerender(<Field label="Mobile" hint="For WhatsApp" />);
    expect(region).toBeEmptyDOMElement();
    expect(input).toBeValid();
  });

  it("keeps two fields with the same label apart", () => {
    render(
      <>
        <Field label="Name" />
        <Field label="Name" />
      </>,
    );
    const [first, second] = screen.getAllByLabelText("Name");
    expect(first?.id).not.toBe(second?.id);
  });

  it("writes phone numbers left to right", () => {
    render(<Field label="Mobile" type="tel" leftToRight />);
    expect(screen.getByLabelText("Mobile")).toHaveAttribute("dir", "ltr");
  });
});
