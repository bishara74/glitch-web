// @vitest-environment node
import { expect, it } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { stations, zones } from "./geometry";

const db = setUpTestDatabase();
// The database gets the racing zone and seat in T-073, which takes this exception out.
const seededZones = zones.filter(({ device }) => device !== "race");
const seededStations = stations.filter(({ zone }) => zone !== "racing");
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);

it("has the zones of the seed", async () => {
  const { rows } = await db.admin<{ id: string }>("select id, device, tier, floor from zones");
  const ours = seededZones.map(({ id, device, tier, floor }) => ({ id, device, tier, floor }));
  expect(ours.sort(byId)).toEqual(rows.sort(byId));
});

it("has the stations of the seed, with the same labels and zones", async () => {
  const { rows } = await db.admin<{ id: string }>(
    "select id, label, zone_id as zone from stations",
  );
  const ours = seededStations.map(({ id, label, zone }) => ({ id, label, zone }));
  expect(ours.sort(byId)).toEqual(rows.sort(byId));
});
