import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dropDraft, keepDraft, readDraft } from "./draft";
import { ForgottenWatch } from "./ForgottenWatch";
import { forgottenStorageName } from "./forgotten";
import { keepUnanswered, readUnanswered } from "./unanswered";

const reload = vi.fn();
const typed = { owner: null, name: "Lina", phone: "0599", username: "lina", whatsapp: true };
const request = {
  key: "00000000-0000-4000-8000-000000000001",
  at: 1,
  choice: { stationIds: ["pc-01"], startsAt: "a", endsAt: "b", controllers: null },
};
/** As another tab does it: the browser then tells this one. */
function removedElsewhere() {
  const at = String(Date.now() + Math.random());
  window.localStorage.setItem(forgottenStorageName, at);
  window.dispatchEvent(new StorageEvent("storage", { key: forgottenStorageName, newValue: at }));
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  reload.mockClear();
});
afterEach(() => {
  cleanup();
  dropDraft();
});

describe("removed in another tab", () => {
  it("empties the draft and the unanswered request and loads anew", () => {
    keepDraft(typed);
    keepUnanswered(request);
    render(<ForgottenWatch reload={reload} />);
    removedElsewhere();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem("glitch.details-draft")).toBeNull();
    expect(window.sessionStorage.getItem("glitch.unanswered-booking")).toBeNull();
    // Written again while the page was on its way out.
    window.sessionStorage.setItem("glitch.details-draft", "{}");
    window.dispatchEvent(new Event("pagehide"));
    expect(window.sessionStorage.getItem("glitch.details-draft")).toBeNull();
  });

  it("a tab that was asleep empties itself when it next reads, and only once", () => {
    keepDraft(typed);
    keepUnanswered(request);
    window.localStorage.setItem(forgottenStorageName, "5");
    expect(readDraft().name).toBe("");
    expect(readUnanswered()).toBeNull();
    keepDraft(typed);
    expect(readDraft().name).toBe("Lina");
  });

  it("another key of the storage changes nothing", () => {
    render(<ForgottenWatch reload={reload} />);
    window.dispatchEvent(new StorageEvent("storage", { key: "other", newValue: "1" }));
    expect(reload).not.toHaveBeenCalled();
  });
});
