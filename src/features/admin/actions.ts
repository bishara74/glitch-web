"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { withDeadline } from "@/server/db/deadline";
import { currentUser, userClient } from "@/server/db/server";
import { consoleDevice, consoleSchema, machineSchema, stationSchema, timestamp } from "./inventory";
import type { StationActionResult } from "./station-action-result";

const editSchema = z.object({
  stationId: z.string().min(1).max(100),
  expectedUpdatedAt: timestamp,
  deviceUuid: z.union([z.guid(), z.literal("")]),
  active: z.enum(["true", "false"]),
});
type Edit = z.infer<typeof editSchema>;

async function applyEdit(edit: Edit, signal: AbortSignal): Promise<StationActionResult> {
  const client = await userClient(signal);
  const { data: found } = await client
    .from("stations")
    .select("id,label,zone_id,device,active,ggleap_device_uuid,updated_at")
    .eq("id", edit.stationId)
    .maybeSingle()
    .throwOnError();
  if (found === null) return "invalid";
  const station = stationSchema.parse(found);
  if (station.updated_at !== edit.expectedUpdatedAt) return "changed";

  const uuid = edit.deviceUuid || null;
  if (uuid && uuid !== station.ggleap_device_uuid) {
    if (station.device === "pc") {
      const { data: machine } = await client
        .from("gg_machines")
        .select("uuid,name")
        .eq("uuid", uuid)
        .maybeSingle()
        .throwOnError();
      if (!machineSchema.safeParse(machine).success) return "incompatible";
    } else {
      const { data: console } = await client
        .from("gg_consoles")
        .select("uuid,name,raw")
        .eq("uuid", uuid)
        .maybeSingle()
        .throwOnError();
      const parsed = consoleSchema.safeParse(console);
      if (!parsed.success || consoleDevice(parsed.data).kind !== station.device)
        return "incompatible";
    }
  }

  // The expected version prevents overwriting another owner's edits. The unique station link
  // constraint arbitrates simultaneous attempts to claim the same device from different rows.
  const { data, error } = await client
    .from("stations")
    .update({ ggleap_device_uuid: uuid, active: edit.active === "true" })
    .eq("id", station.id)
    .eq("updated_at", edit.expectedUpdatedAt)
    .select("id")
    .maybeSingle();
  if (error?.code === "23505") return "taken";
  if (error?.code === "42501") return "forbidden";
  if (error) return "unavailable";
  return z.object({ id: z.string() }).safeParse(data).success ? "saved" : "changed";
}

export async function saveStation(
  _previous: StationActionResult,
  form: FormData,
): Promise<StationActionResult> {
  try {
    // A client can post directly, so this check must also be on the write path. RLS stays in force.
    if ((await currentUser())?.role !== "owner") return "forbidden";
    const parsed = editSchema.safeParse({
      stationId: form.get("stationId"),
      expectedUpdatedAt: form.get("expectedUpdatedAt"),
      deviceUuid: form.get("deviceUuid"),
      active: form.get("active"),
    });
    if (!parsed.success) return "invalid";
    const result = await withDeadline(5000, (signal) => applyEdit(parsed.data, signal));
    if (
      result === "saved" ||
      result === "changed" ||
      result === "taken" ||
      result === "incompatible"
    )
      refresh();
    return result;
  } catch {
    return "unavailable";
  }
}
