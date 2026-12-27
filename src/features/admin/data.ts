import "server-only";
import { z } from "zod";
import { withDeadline } from "@/server/db/deadline";
import { currentUser, userClient } from "@/server/db/server";
import {
  blockSchema,
  consoleDevice,
  consoleSchema,
  jobSchema,
  machineDevice,
  machineSchema,
  stationSchema,
  timestamp,
  zoneSchema,
} from "./inventory";

const syncSchema = z.object({ live_at: timestamp.nullable() });
const settingsSchema = z.object({ utc_offset_override_minutes: z.int().nullable() });
export type Client = Awaited<ReturnType<typeof userClient>>;

export async function readDevices(client: Client) {
  const [machines, consoles] = await Promise.all([
    client.from("gg_machines").select("uuid,name").order("name").throwOnError(),
    client.from("gg_consoles").select("uuid,name,raw").order("name").throwOnError(),
  ]);
  return [
    ...z.array(machineSchema).parse(machines.data).map(machineDevice),
    ...z.array(consoleSchema).parse(consoles.data).map(consoleDevice),
  ];
}

async function readInventory(client: Client) {
  const [stations, devices, sync, settings] = await Promise.all([
    client
      .from("stations")
      .select("id,label,zone_id,device,active,ggleap_device_uuid,updated_at")
      .order("id")
      .throwOnError(),
    readDevices(client),
    client.from("map_status").select("live_at").single().throwOnError(),
    client.from("settings_public").select("utc_offset_override_minutes").single().throwOnError(),
  ]);
  return {
    stations: z.array(stationSchema).parse(stations.data),
    devices,
    liveAt: syncSchema.parse(sync.data).live_at,
    utcOffsetMinutes: settingsSchema.parse(settings.data).utc_offset_override_minutes,
    asOf: new Date().toISOString(),
  };
}

async function readStations(client: Client) {
  const [inventory, zones, blocks] = await Promise.all([
    readInventory(client),
    client.from("zones").select("id,name_ar,name_en").throwOnError(),
    client
      .from("station_busy")
      .select("station_id,starts_at,ends_at")
      .eq("kind", "blocked")
      .lte("starts_at", new Date().toISOString())
      .gt("ends_at", new Date().toISOString())
      .throwOnError(),
  ]);
  return {
    ...inventory,
    zones: z.array(zoneSchema).parse(zones.data),
    blocks: z.array(blockSchema).parse(blocks.data),
  };
}

async function readHealth(client: Client) {
  const [inventory, jobs] = await Promise.all([
    readInventory(client),
    client
      .from("gg_sync_state")
      .select("job,last_run_at,last_ok_at,last_error")
      .order("job")
      .throwOnError(),
  ]);
  return { ...inventory, jobs: z.array(jobSchema).parse(jobs.data) };
}

export type StationsData = Awaited<ReturnType<typeof readStations>>;
export type HealthData = Awaited<ReturnType<typeof readHealth>>;

export type AdminResult<T> =
  | { status: "ready"; role: "staff" | "owner"; data: T }
  | { status: "denied"; signedIn: boolean }
  | { status: "unavailable" };

/** Runs `read` as the signed-in person, and only when they are staff or an owner. */
export async function readForStaff<T>(
  read: (client: Client) => Promise<T>,
): Promise<AdminResult<T>> {
  try {
    const user = await currentUser();
    if (!user || (user.role !== "staff" && user.role !== "owner")) {
      return { status: "denied", signedIn: Boolean(user) };
    }
    const data = await withDeadline(5000, async (signal) => read(await userClient(signal)));
    return { status: "ready", role: user.role, data };
  } catch {
    return { status: "unavailable" };
  }
}

export const stationsPageData = () => readForStaff(readStations);
export const healthPageData = () => readForStaff(readHealth);
