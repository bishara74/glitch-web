// @vitest-environment node
import { expect, it } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { stations, zones } from "./geometry";

const db = setUpTestDatabase();
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);

it("has the zones of the seed", async () => {
  // T-015 will draw R1 and remove this temporary filter.
  const { rows } = await db.admin<{ id: string }>(
    "select id, device, tier, floor from zones where device <> 'race'",
  );
  const ours = zones.map(({ id, device, tier, floor }) => ({ id, device, tier, floor }));
  expect(ours.sort(byId)).toEqual(rows.sort(byId));
});

it("has the stations of the seed, with the same labels and zones", async () => {
  const { rows } = await db.admin<{ id: string }>(
    "select id, label, zone_id as zone from stations where device <> 'race'",
  );
  const ours = stations.map(({ id, label, zone }) => ({ id, label, zone }));
  expect(ours.sort(byId)).toEqual(rows.sort(byId));
});
