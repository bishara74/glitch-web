import { z } from "zod";

export const deviceKind = z.enum(["pc", "ps5", "race"]);
export const timestamp = z.iso.datetime({ offset: true });

export const stationSchema = z.object({
  id: z.string(),
  label: z.string(),
  zone_id: z.string(),
  device: deviceKind,
  active: z.boolean(),
  ggleap_device_uuid: z.guid().nullable(),
  updated_at: timestamp,
});
export type AdminStation = z.infer<typeof stationSchema>;

export const zoneSchema = z.object({ id: z.string(), name_ar: z.string(), name_en: z.string() });
export type AdminZone = z.infer<typeof zoneSchema>;

export const machineSchema = z.object({ uuid: z.guid(), name: z.string() });
export const consoleSchema = machineSchema.extend({ raw: z.unknown() });
export type AdminDevice = {
  uuid: string;
  name: string;
  kind: z.infer<typeof deviceKind> | "other";
};

const consoleType = z.object({ Type: z.string() });

export function machineDevice(machine: z.infer<typeof machineSchema>): AdminDevice {
  return { ...machine, kind: "pc" };
}

export function consoleDevice(console: z.infer<typeof consoleSchema>): AdminDevice {
  const type = consoleType.safeParse(console.raw);
  const kind = !type.success
    ? "other"
    : type.data.Type === "Ps5"
      ? "ps5"
      : type.data.Type === "Ps4"
        ? "race"
        : "other";
  return { uuid: console.uuid, name: console.name, kind };
}

export const blockSchema = z.object({
  station_id: z.string(),
  starts_at: timestamp,
  ends_at: timestamp,
});
export type AdminBlock = z.infer<typeof blockSchema>;

export const jobSchema = z.object({
  job: z.string(),
  last_run_at: timestamp.nullable(),
  last_ok_at: timestamp.nullable(),
  last_error: z.string().nullable(),
});
export type AdminJob = z.infer<typeof jobSchema>;

/** The current station links, rather than last tick's cache links, own a device. */
export function unlinkedDevices(stations: AdminStation[], devices: AdminDevice[]): AdminDevice[] {
  const linked = new Set(stations.map((station) => station.ggleap_device_uuid));
  return devices.filter((device) => !linked.has(device.uuid));
}

export function choicesFor(station: AdminStation, unlinked: AdminDevice[]): AdminDevice[] {
  return unlinked.filter((device) => device.kind === station.device);
}

export function linkedDevice(
  station: AdminStation,
  devices: AdminDevice[],
): AdminDevice | undefined {
  return devices.find(
    (device) => device.uuid === station.ggleap_device_uuid && device.kind === station.device,
  );
}

export function linkStatus(
  station: AdminStation,
  devices: AdminDevice[],
): "unlinked" | "missing" | "linked" {
  if (!station.ggleap_device_uuid) return "unlinked";
  return linkedDevice(station, devices) ? "linked" : "missing";
}
