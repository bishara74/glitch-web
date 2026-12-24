import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import { FloorMap, type FloorMapProps } from "./FloorMap";
import { stations, zones } from "./geometry";
import { sampleStates } from "./sampleStates";
import type { StationState } from "./stationState";

afterEach(cleanup);

const phone = { w: 358, h: 498 };
const desktop = { w: 680, h: 540 };
const none = { device: null, tier: null };

function show(locale: "ar" | "en", props: Partial<FloorMapProps> = {}) {
  return render(
    <NextIntlClientProvider locale={locale} messages={{ map: (locale === "ar" ? ar : en).map }}>
      <FloorMap
        states={sampleStates(0)}
        picked={[]}
        filter={none}
        view="center"
        size={desktop}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

describe("the map", () => {
  it.each([
    ["ar", "الطابق الأرضي", "الطابق الأول"],
    ["en", "Ground floor", "First floor"],
  ] as const)("in %s has 40 stations downstairs and 2 upstairs", (locale, ground, first) => {
    show(locale);
    const stationName = locale === "ar" ? /^محطة/ : /^Station/;
    const on = (floor: string) =>
      within(screen.getByRole("group", { name: floor })).getAllByRole("button", {
        name: stationName,
      });
    expect(on(ground)).toHaveLength(40);
    expect(on(first)).toHaveLength(2);
  });

  it("runs left to right, with labels in the direction of the language", () => {
    const { container } = show("ar");
    expect(container.firstElementChild).toHaveAttribute("dir", "ltr");
    expect(screen.getByText("PC عادي")).toHaveAttribute("dir", "rtl");
    expect(screen.getByText("الطابق الأرضي")).toHaveAttribute("dir", "rtl");
  });

  it("names a station with its number, zone and state", () => {
    show("en", { picked: ["pc-20"] });
    for (const name of [
      "Station 07, PC, free",
      "Station 03, PC, booked",
      "Station 11, PC, playing now",
      "Station 20, VIP 1, selected",
      "Station P6, VIP PS5 1, Playing · free at 21:00",
    ]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it.each([
    ["ar", "محطة R1، سباق، فاضية", "اعرض سباق", "سباق"],
    ["en", "Station R1, Steering wheel (racing), free", "Show Racing", "Racing"],
  ] as const)("in %s names the racing seat in full and labels it briefly", (locale, ...names) => {
    show(locale);
    const [station, zone, label] = names;
    expect(screen.getByRole("button", { name: station })).toHaveTextContent("R1");
    expect(screen.getByRole("button", { name: zone })).toHaveTextContent(label);
  });

  it("has a button for every zone and station and for nothing else, so none for the café", () => {
    show("en");
    expect(screen.getAllByRole("button")).toHaveLength(zones.length + stations.length);
  });

  it("lets only free and picked stations of a lit zone be pressed", () => {
    show("en", { filter: { device: "pc", tier: "vip" }, picked: ["pc-20"] });
    const station = (name: RegExp) => screen.getByRole("button", { name });
    expect(station(/^Station 15/)).not.toHaveAttribute("aria-disabled");
    expect(station(/^Station 20/)).not.toHaveAttribute("aria-disabled");
    expect(station(/^Station 20/)).toHaveAttribute("aria-pressed", "true");
    expect(station(/^Station 17/)).toHaveAttribute("aria-disabled", "true");
    expect(station(/^Station 01/)).toHaveAttribute("aria-disabled", "true");
  });

  it("on a phone, opens stations only once the camera is on the lit zones", () => {
    const filter = { device: "pc", tier: "vip" } as const;
    const { unmount } = show("en", { filter, size: phone });
    expect(screen.getByRole("button", { name: /^Station 15/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("button", { name: "Show VIP 1" })).not.toHaveAttribute("aria-disabled");
    unmount();
    show("en", { filter, size: phone, view: "lit" });
    expect(screen.getByRole("button", { name: /^Station 15/ })).not.toHaveAttribute(
      "aria-disabled",
    );
    expect(screen.getByRole("button", { name: "Show VIP 1" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});

describe("presses", () => {
  const filter = { device: null, tier: "regular" } as const;
  const station = (name: RegExp) => screen.getByRole("button", { name });

  it("are told to whoever uses the map", () => {
    const onStation = vi.fn();
    const onZone = vi.fn();
    show("en", { filter, onStation, onZone });
    station(/^Station 01/).click();
    station(/^Station R1/).click();
    screen.getByRole("button", { name: "Show VIP 1" }).click();
    expect(onStation.mock.calls).toEqual([["pc-01"], ["race-1"]]);
    expect(onZone).toHaveBeenCalledWith(zones.find(({ id }) => id === "pc-vip-1"));
  });

  it("add no second device type, and no more stations than a booking holds", () => {
    const { unmount } = show("en", { filter, picked: ["pc-01"] });
    expect(station(/^Station 02/)).not.toHaveAttribute("aria-disabled");
    expect(station(/^Station P1/)).toHaveAttribute("aria-disabled", "true");
    expect(station(/^Station R1/)).not.toHaveAttribute("aria-disabled");
    unmount();
    show("en", { filter, picked: ["pc-01"], maxStations: 1 });
    expect(station(/^Station 02/)).toHaveAttribute("aria-disabled", "true");
    expect(station(/^Station 01/)).not.toHaveAttribute("aria-disabled");
  });
});

describe("the tag of an occupied room", () => {
  const from = "2026-11-19T20:00:00+02:00";
  const to = "2026-11-19T22:00:00+02:00";

  it.each<[StationState, string, string]>([
    [
      { kind: "playing", until: "2026-11-19T21:00:00+02:00" },
      "عم يلعب حدا · بتفضى 21:00",
      "Playing · free at 21:00",
    ],
    [{ kind: "playing", until: null }, "عم يلعب حدا", "Playing"],
    [{ kind: "booked", from, to }, "محجوزة 20:00–22:00", "Booked 20:00–22:00"],
    [{ kind: "booked", from, to: null }, "محجوزة", "Booked"],
    [{ kind: "booked", from: null, to: null }, "محجوزة", "Booked"],
  ])("%j", (state, arabic, english) => {
    for (const [locale, text] of [
      ["ar", arabic],
      ["en", english],
    ] as const) {
      const states = { ...sampleStates(0), "ps-7": state };
      const { container, unmount } = show(locale, { states });
      const tags = [...container.querySelectorAll(".map-tag")];
      expect(tags[1]?.textContent).toBe(text);
      unmount();
    }
  });

  it("tells the time by the center's clock when the owner has set it", () => {
    const states = { ...sampleStates(0), "ps-7": { kind: "booked" as const, from, to } };
    const { container } = show("en", { states, clock: { utcOffsetMinutes: 180 } });
    expect([...container.querySelectorAll(".map-tag")][1]?.textContent).toBe("Booked 21:00–23:00");
  });

  it("tells when a room is free again by that clock too", () => {
    const until = "2026-11-19T21:00:00+02:00";
    const states = { ...sampleStates(0), "ps-7": { kind: "playing" as const, until } };
    const { container } = show("en", { states, clock: { utcOffsetMinutes: 180 } });
    expect([...container.querySelectorAll(".map-tag")][1]?.textContent).toBe(
      "Playing · free at 22:00",
    );
  });

  it("is missing in a free room and on every other station", () => {
    const { container } = show("en");
    expect(container.querySelectorAll(".map-tag")).toHaveLength(1);
  });
});

describe("the keyboard", () => {
  const stopsOf = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .filter((button) => button.tabIndex === 0)
      .map((button) => button.getAttribute("aria-label")?.split(",")[0]);

  it("goes through the stations that can be pressed in number order", () => {
    const { container } = show("en", { filter: { device: null, tier: "regular" } });
    const stations = stopsOf(container).filter((name) => name?.startsWith("Station"));
    expect(stations).toEqual(
      ["01", "02", "05", "06", "07", "08", "10", "13", "14", "P1", "P3", "P4", "P5", "R1"]
        .filter((label) => label !== "P4")
        .map((label) => `Station ${label}`),
    );
  });

  it("passes by the zones of a floor that is off the screen", () => {
    const { container } = show("en", { size: phone, view: 1 });
    expect(stopsOf(container)).toEqual(["Show VIP PS5 1", "Show VIP PS5 2"]);
    // A screen reader may still press one, and the camera goes there.
    expect(screen.getByRole("button", { name: "Show VIP 1" })).not.toHaveAttribute("aria-disabled");
  });

  it("is not told anything by a press on what can't be pressed", () => {
    const onStation = vi.fn();
    const onZone = vi.fn();
    const filter = { device: "pc", tier: "vip" } as const;
    show("en", { filter, size: phone, view: "lit", onStation, onZone });
    screen.getByRole("button", { name: /^Station 17/ }).click();
    screen.getByRole("button", { name: "Show VIP 1" }).click();
    expect(onStation).not.toHaveBeenCalled();
    expect(onZone).not.toHaveBeenCalled();
  });
});

describe("why an open station can't be pressed", () => {
  const why = (label: string) => {
    const button = screen.getByRole("button", { name: new RegExp(`^(Station|محطة) ${label}[,،]`) });
    const id = button.getAttribute("aria-describedby");
    return id === null ? null : document.getElementById(id)?.textContent;
  };
  const filter = { device: null, tier: "regular" } as const;

  it.each([
    ["en", "To pick it, show VIP 1 first", "One device type per booking", "Your selection is full"],
    [
      "ar",
      "لتختارها، اعرض VIP 1 بالأول",
      "كل حجز لنوع جهاز واحد",
      "وصلت لأكتر عدد محطات بالحجز الواحد",
    ],
  ] as const)("is said in %s", (locale, zone, device, full) => {
    const { unmount } = show(locale, { filter, picked: ["pc-01"] });
    expect(why("15")).toBe(zone);
    expect(why("P1")).toBe(device);
    expect(why("02")).toBeNull();
    // A taken one says it in its name.
    expect(why("03")).toBeNull();
    unmount();
    show(locale, { filter, picked: ["pc-01"], maxStations: 1 });
    expect(why("02")).toBe(full);
    expect(why("01")).toBeNull();
  });
});

describe("what can't be booked", () => {
  it.each([
    ["ar", "الكافيه: 6 طاولات وتلفزيون", "الممر"],
    ["en", "Café: six tables and a TV", "Corridor"],
  ] as const)("is named once in %s and takes no focus", (locale, ...names) => {
    show(locale);
    for (const name of names) {
      expect(screen.getByText(name)).not.toHaveAttribute("tabindex");
      expect(screen.getByText(name).tagName).toBe("P");
    }
  });
});
