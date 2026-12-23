// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveStation } from "./actions";
import type { AdminStation } from "./inventory";

const { currentUser, userClient, refresh } = vi.hoisted(() => ({
  currentUser: vi.fn(),
  userClient: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/server/db/server", () => ({ currentUser, userClient }));
vi.mock("next/cache", () => ({ refresh }));

const id = "00000000-0000-4000-8000-000000000022";
const station: AdminStation = {
  id: "pc-01",
  label: "01",
  zone_id: "pc-regular",
  device: "pc",
  active: true,
  ggleap_device_uuid: null,
  updated_at: "2026-12-23T18:30:00.123456+00:00",
};

function form(overrides: Record<string, string> = {}) {
  const input = new FormData();
  for (const [key, value] of Object.entries({
    stationId: station.id,
    expectedUpdatedAt: station.updated_at,
    deviceUuid: id,
    active: "true",
    ...overrides,
  }))
    input.set(key, value);
  return input;
}

function read(data: unknown) {
  return {
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockReturnThis(),
    throwOnError: vi.fn().mockResolvedValue({ data }),
  };
}

function database({
  found = station,
  device = { uuid: id, name: "Fake device", raw: { Type: "Ps4" } },
  write = { data: { id: station.id }, error: null },
}: {
  found?: AdminStation;
  device?: unknown;
  write?: { data: unknown; error: null | { code: string } };
} = {}) {
  const writeQuery = {
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(write),
  };
  const update = vi.fn(() => writeQuery);
  const from = vi.fn((table: string) =>
    table === "stations" ? { select: () => read(found), update } : { select: () => read(device) },
  );
  userClient.mockResolvedValue({ from });
  return { from, update, writeQuery };
}

beforeEach(() => {
  vi.clearAllMocks();
  currentUser.mockResolvedValue({ role: "owner" });
});

describe("station owner action", () => {
  it.each([null, { role: "customer" }, { role: "staff" }])(
    "rejects a direct submission from %j",
    async (actor) => {
      currentUser.mockResolvedValue(actor);
      expect(await saveStation("initial", form())).toBe("forbidden");
      expect(userClient).not.toHaveBeenCalled();
    },
  );

  it("validates before making a database request", async () => {
    expect(await saveStation("initial", form({ deviceUuid: "bad-id" }))).toBe("invalid");
    expect(userClient).not.toHaveBeenCalled();
  });

  it("does not overwrite a station edited concurrently", async () => {
    const db = database({ found: { ...station, updated_at: "2026-12-23T18:31:00+00:00" } });
    expect(await saveStation("initial", form())).toBe("changed");
    expect(db.update).not.toHaveBeenCalled();
  });

  it("does not link a racing PS4 to a PS5 station", async () => {
    const db = database({ found: { ...station, device: "ps5" } });
    expect(await saveStation("initial", form())).toBe("incompatible");
    expect(db.update).not.toHaveBeenCalled();
  });

  it("does not link a vanished PC", async () => {
    const db = database({ device: null });
    expect(await saveStation("initial", form())).toBe("incompatible");
    expect(db.update).not.toHaveBeenCalled();
  });

  it("claims a PS4 for the racing station via the console cache", async () => {
    const db = database({ found: { ...station, device: "race" } });
    expect(await saveStation("initial", form())).toBe("saved");
    expect(db.from).toHaveBeenCalledWith("gg_consoles");
    expect(db.update).toHaveBeenCalledWith({ ggleap_device_uuid: id, active: true });
    expect(db.writeQuery.eq).toHaveBeenCalledWith("updated_at", station.updated_at);
    expect(refresh).toHaveBeenCalled();
  });

  it("reports a device claimed by another station without retrying", async () => {
    const db = database({ write: { data: null, error: { code: "23505" } } });
    expect(await saveStation("initial", form())).toBe("taken");
    expect(db.update).toHaveBeenCalledTimes(1);
  });

  it("reports a concurrent version change at write time", async () => {
    database({ write: { data: null, error: null } });
    expect(await saveStation("initial", form())).toBe("changed");
  });

  it("can unlink and deactivate without fetching a device", async () => {
    const db = database({ found: { ...station, ggleap_device_uuid: id } });
    expect(await saveStation("initial", form({ deviceUuid: "", active: "false" }))).toBe("saved");
    expect(db.from).not.toHaveBeenCalledWith("gg_machines");
    expect(db.update).toHaveBeenCalledWith({ ggleap_device_uuid: null, active: false });
  });
});
