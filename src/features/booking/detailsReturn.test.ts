import { describe, expect, it } from "vitest";
import { readControllers, readDetailsChoice } from "./detailsAddress";
import { seenFromHere } from "./ownHold";
import { night, snapshot } from "./testing";

const startsAt = night("20:00").toISOString();
const endsAt = night("21:00").toISOString();
const range = (stationId: "pc-20" | "pc-21") => ({
  id: stationId,
  stationId,
  from: startsAt,
  to: endsAt,
});

describe("this browser's own hold", () => {
  const hold = { stationIds: ["pc-20"], startsAt, endsAt, releasedAt: null };

  it("does not make its own seats look taken", () => {
    const seen = seenFromHere(snapshot([range("pc-20"), range("pc-21")]), hold, null);
    expect(seen.busy.map((one) => one.stationId)).toEqual(["pc-21"]);
  });

  it("shows the seats that turned out to be somebody else's", () => {
    const back = { sheet: true, taken: ["pc-21"], startsAt, endsAt };
    const seen = seenFromHere(snapshot([]), null, back);
    expect(seen.busy.map((one) => one.stationId)).toEqual(["pc-21"]);
  });
});

describe("the details screen's address", () => {
  const read = (query: string) =>
    readDetailsChoice(new URLSearchParams(query), snapshot([]), night("19:45"));

  it("names the choice of the booking page", () => {
    expect(read("d=pc&t=vip&s=20,21&at=20:00&len=60")).toMatchObject({
      stationIds: ["pc-20", "pc-21"],
      startsAt,
      endsAt,
      controllers: null,
    });
  });

  it.each(["", "d=pc", "d=pc&t=vip&s=20&at=04:00&len=60", "d=pc&t=vip&s=20&len=17"])(
    "%s: is for the map to settle",
    (query) => expect(read(query)).toBeNull(),
  );

  it.each([
    [null, 2],
    ["3", 3],
    ["9", 2],
    ["x", 2],
  ])("controllers %s", (value, expected) => expect(readControllers(value)).toBe(expected));
});
