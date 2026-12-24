import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { saveStation } from "./actions";
import type { AdminDevice, AdminStation } from "./inventory";
import { StationEditor, type EditorLabels } from "./StationEditor";

vi.mock("./actions", () => ({ saveStation: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
const save = vi.mocked(saveStation);

// jsdom does not implement the native modal methods used by Sheet and Dialog.
const dialog = HTMLDialogElement.prototype;
const showModal = Object.getOwnPropertyDescriptor(dialog, "showModal");
const closeDialog = Object.getOwnPropertyDescriptor(dialog, "close");
beforeAll(() => {
  Object.defineProperties(dialog, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});
afterAll(() => {
  if (showModal) Object.defineProperty(dialog, "showModal", showModal);
  else Reflect.deleteProperty(dialog, "showModal");
  if (closeDialog) Object.defineProperty(dialog, "close", closeDialog);
  else Reflect.deleteProperty(dialog, "close");
});

beforeEach(() => {
  save.mockReset();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const labels: EditorLabels = {
  device: "Linked device",
  active: "Active",
  unlinked: "Unlinked",
  missing: "Missing",
  close: "Close",
  save: "Save changes",
  confirm: "Confirm change",
  cancel: "Cancel",
  offline: "Offline",
  results: {
    saved: "Saved",
    forbidden: "Forbidden",
    invalid: "Invalid",
    changed: "Changed",
    taken: "Taken",
    incompatible: "Incompatible",
    unavailable: "Couldn't save the changes.",
  },
};

const oldDevice: AdminDevice = { uuid: "old-device", name: "PC 01", kind: "pc" };
const newDevice: AdminDevice = { uuid: "new-device", name: "PC 02", kind: "pc" };
const confirmTitle = "Change station 01?";

it.each([
  { linked: true, changeDevice: true, transport: false },
  { linked: true, changeDevice: true, transport: true },
  { linked: false, changeDevice: true, transport: false },
  { linked: false, changeDevice: true, transport: true },
  { linked: true, changeDevice: false, transport: false },
])(
  "retries the same edit after failure (linked=$linked, changeDevice=$changeDevice, transport=$transport)",
  async ({ linked, changeDevice, transport }) => {
    if (transport) save.mockRejectedValueOnce(new Error("Disconnected"));
    else save.mockResolvedValueOnce("unavailable");
    save.mockResolvedValueOnce("saved");

    const station: AdminStation = {
      id: "pc-01",
      label: "01",
      zone_id: "pc-regular",
      device: "pc",
      active: linked && changeDevice,
      ggleap_device_uuid: linked ? oldDevice.uuid : null,
      updated_at: "2026-12-23T12:00:00Z",
    };
    render(
      <StationEditor
        station={station}
        choices={[newDevice]}
        linked={linked ? oldDevice : undefined}
        title="Edit station 01"
        confirmTitle={confirmTitle}
        confirmBody="Changing this station can affect availability."
        labels={labels}
        onClose={() => {}}
      />,
    );
    const user = userEvent.setup();
    const device = screen.getByRole("combobox", { name: labels.device });
    const active = screen.getByRole("checkbox", { name: labels.active });
    const submit = screen.getByRole("button", { name: labels.save });
    const selectedUuid = changeDevice ? newDevice.uuid : oldDevice.uuid;
    if (changeDevice) await user.selectOptions(device, selectedUuid);
    await user.click(active);

    async function send() {
      const count = save.mock.calls.length;
      await user.click(submit);
      if (linked && changeDevice) {
        expect(save).toHaveBeenCalledTimes(count);
        const confirmation = within(screen.getByRole("dialog", { name: confirmTitle }));
        await user.click(confirmation.getByRole("button", { name: labels.confirm }));
      } else {
        expect(screen.queryByRole("dialog", { name: confirmTitle })).not.toBeInTheDocument();
      }
    }

    await send();
    expect(await screen.findByRole("status")).toHaveTextContent(labels.results.unavailable);
    expect(device).toHaveValue(selectedUuid);
    expect(active).toHaveProperty("checked", !station.active);
    expect(submit).not.toHaveAttribute("aria-disabled");

    await send();
    expect(await screen.findByText(labels.results.saved)).toBeInTheDocument();
    const expected = {
      stationId: station.id,
      expectedUpdatedAt: station.updated_at,
      deviceUuid: selectedUuid,
      active: String(!station.active),
    };
    expect(save.mock.calls.map(([, form]) => Object.fromEntries(form))).toEqual([
      expected,
      expected,
    ]);
  },
);
