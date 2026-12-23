import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Chip, RemovableStationChip } from "./Chip";
import { Segmented } from "./Segmented";
import { Stepper } from "./Stepper";

afterEach(cleanup);

type Device = "pc" | "ps5";

function Devices({ clearable }: { clearable?: boolean }) {
  const [device, setDevice] = useState<Device | null>(null);
  return (
    <Segmented<Device>
      label="Device"
      options={[
        { value: "pc", label: "PC" },
        { value: "ps5", label: "PS5" },
      ]}
      value={device}
      onChange={setDevice}
      clearable={clearable}
      clearHint="Press again to clear"
    />
  );
}

describe("Segmented", () => {
  it("is a named group in which one option is chosen at a time", async () => {
    render(<Devices />);
    expect(screen.getByRole("group", { name: "Device" })).toBeInTheDocument();
    const pc = screen.getByRole("radio", { name: "PC" });
    const ps5 = screen.getByRole("radio", { name: "PS5" });
    await userEvent.click(pc);
    expect(pc).toBeChecked();
    await userEvent.click(ps5);
    expect(ps5).toBeChecked();
    expect(pc).not.toBeChecked();
  });

  it("keeps the choice on a second press, and clears it only where that is asked for", async () => {
    const { unmount } = render(<Devices />);
    await userEvent.dblClick(screen.getByText("PC"));
    expect(screen.getByRole("radio", { name: "PC" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "PC" })).not.toHaveAccessibleDescription();
    unmount();

    render(<Devices clearable />);
    await userEvent.click(screen.getByText("PC"));
    const pc = screen.getByRole("radio", { name: "PC" });
    expect(pc).toBeChecked();
    expect(pc).toHaveAccessibleDescription("Press again to clear");
    expect(screen.getByRole("radio", { name: "PS5" })).not.toHaveAccessibleDescription();
    await userEvent.click(screen.getByText("PC"));
    expect(screen.getByRole("radio", { name: "PC" })).not.toBeChecked();
  });
});

describe("Chip", () => {
  it("tells whether it is chosen", () => {
    render(<Chip pressed>18:00</Chip>);
    expect(screen.getByRole("button", { name: "18:00", pressed: true })).toBeEnabled();
  });

  it("cannot be pressed when it is taken", async () => {
    const pick = vi.fn();
    render(
      <Chip pressed={false} taken aria-label="18:00, taken" onClick={pick}>
        18:00
      </Chip>,
    );
    await userEvent.click(screen.getByRole("button", { name: "18:00, taken" }));
    expect(pick).not.toHaveBeenCalled();
  });

  it("takes a picked station away", async () => {
    const remove = vi.fn();
    render(<RemovableStationChip number="07" removeLabel="Remove station 07" onRemove={remove} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove station 07" }));
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe("Stepper", () => {
  function Hours({ start, step }: { start: number; step?: number }) {
    const [hours, setHours] = useState(start);
    return (
      <Stepper
        label="How long"
        value={hours}
        valueText={`${hours} hours`}
        min={1}
        max={6}
        step={step}
        lessLabel="Shorter"
        moreLabel="Longer"
        onChange={setHours}
      />
    );
  }

  it("stops at both limits and keeps the focus there", async () => {
    render(<Hours start={5} />);
    const longer = screen.getByRole("button", { name: "Longer" });
    const shorter = screen.getByRole("button", { name: "Shorter" });
    await userEvent.click(longer);
    expect(longer).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(longer);
    expect(screen.getByText("6 hours")).toBeInTheDocument();
    expect(longer).toHaveFocus();
    for (let press = 0; press < 8; press++) await userEvent.click(shorter);
    expect(screen.getByText("1 hours")).toBeInTheDocument();
    expect(shorter).toHaveAttribute("aria-disabled", "true");
    expect(longer).not.toHaveAttribute("aria-disabled");
  });

  it("comes back inside when the limits have moved past the value", async () => {
    const change = vi.fn();
    const words = { label: "How long", lessLabel: "Shorter", moreLabel: "Longer", valueText: "" };
    const { rerender } = render(<Stepper {...words} value={6} min={1} max={3} onChange={change} />);
    await userEvent.click(screen.getByRole("button", { name: "Shorter" }));
    expect(change).toHaveBeenLastCalledWith(3);
    rerender(<Stepper {...words} value={1} min={3} max={6} onChange={change} />);
    await userEvent.click(screen.getByRole("button", { name: "Longer" }));
    expect(change).toHaveBeenLastCalledWith(3);
  });

  it("never steps past a limit, and reads the new value out", async () => {
    render(<Hours start={5} step={2} />);
    await userEvent.click(screen.getByRole("button", { name: "Longer" }));
    expect(screen.getByText("6 hours")).toHaveAttribute("aria-live", "polite");
  });
});
