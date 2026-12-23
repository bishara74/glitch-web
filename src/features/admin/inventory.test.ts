import { expect, it } from "vitest";
import { liveIsStale } from "@/lib/time";
import {
  choicesFor,
  consoleDevice,
  linkStatus,
  unlinkedDevices,
  type AdminStation,
} from "./inventory";

const station: AdminStation = {
  id: "race-1",
  label: "R1",
  zone_id: "racing",
  device: "race",
  active: true,
  ggleap_device_uuid: null,
  updated_at: "2026-12-23T18:00:00Z",
};
const device = (uuid: string, type: string) =>
  consoleDevice({ uuid, name: type, raw: { Type: type } });

it("uses current station links to offer only free compatible devices, including R1's PS4", () => {
  const ps4 = device("a", "Ps4");
  const ps5 = device("b", "Ps5");
  const unknown = device("c", "Other");
  const devices = [ps4, ps5, unknown];
  expect(choicesFor(station, unlinkedDevices([station], devices))).toEqual([ps4]);
  expect(
    choicesFor(station, unlinkedDevices([{ ...station, ggleap_device_uuid: "a" }], devices)),
  ).toEqual([]);
  expect(linkStatus(station, devices)).toBe("unlinked");
  expect(linkStatus({ ...station, ggleap_device_uuid: "a" }, devices)).toBe("linked");
  expect(linkStatus({ ...station, ggleap_device_uuid: "b" }, devices)).toBe("missing");
  expect(linkStatus({ ...station, ggleap_device_uuid: "vanished" }, devices)).toBe("missing");
});

it("marks missing and two-minute-old live data appropriately", () => {
  const now = new Date("2026-12-23T22:01:00Z");
  expect(liveIsStale(null, now)).toBe(true);
  expect(liveIsStale("2026-12-23T21:59:00Z", now)).toBe(false);
  expect(liveIsStale("2026-12-23T21:58:59Z", now)).toBe(true);
});
