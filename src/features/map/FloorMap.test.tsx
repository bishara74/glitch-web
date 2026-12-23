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
    expect(station(/^Station 15/)).toBeEnabled();
    expect(station(/^Station 20/)).toBeEnabled();
    expect(station(/^Station 20/)).toHaveAttribute("aria-pressed", "true");
    expect(station(/^Station 17/)).toBeDisabled();
    expect(station(/^Station 01/)).toBeDisabled();
  });

  it("on a phone, opens stations only once the camera is on the lit zones", () => {
    const filter = { device: "pc", tier: "vip" } as const;
    const { unmount } = show("en", { filter, size: phone });
    expect(screen.getByRole("button", { name: /^Station 15/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Show VIP 1" })).toBeEnabled();
    unmount();
    show("en", { filter, size: phone, view: "lit" });
    expect(screen.getByRole("button", { name: /^Station 15/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Show VIP 1" })).toBeDisabled();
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
    expect(station(/^Station 02/)).toBeEnabled();
    expect(station(/^Station P1/)).toBeDisabled();
    expect(station(/^Station R1/)).toBeEnabled();
    unmount();
    show("en", { filter, picked: ["pc-01"], maxStations: 1 });
    expect(station(/^Station 02/)).toBeDisabled();
    expect(station(/^Station 01/)).toBeEnabled();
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

  it("is missing in a free room and on every other station", () => {
    const { container } = show("en");
    expect(container.querySelectorAll(".map-tag")).toHaveLength(1);
  });
});
