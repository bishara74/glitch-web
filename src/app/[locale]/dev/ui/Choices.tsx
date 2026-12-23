"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { MapFilters } from "@/features/map/MapFilters";
import type { MapFilter } from "@/features/map/looks";
import { Chip, RemovableStationChip, StationChip } from "@/ui/Chip";
import { Stepper } from "@/ui/Stepper";
import type { Copy } from "./copy";

const times = ["16:00", "17:00", "18:00", "19:00", "20:00", "21:00", "22:00", "23:00"];
const taken = ["18:00", "19:00"];

/** The booking page's filters. */
export function Filters() {
  const [{ device, tier }, setFilter] = useState<MapFilter>({ device: "pc", tier: null });
  return (
    <div className="max-w-90">
      <MapFilters
        device={device}
        tier={tier}
        onDevice={(next) => setFilter({ device: next, tier: next === "race" ? null : tier })}
        onTier={(next) => setFilter({ device, tier: next })}
      />
    </div>
  );
}

export function Times({ text }: { text: Copy["chip"] }) {
  const [time, setTime] = useState("20:00");
  return (
    <fieldset className="min-w-0">
      <legend className="type-text-strong mb-2.5">{text.times}</legend>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))] gap-2">
        {times.map((hour) => {
          const isTaken = taken.includes(hour);
          return (
            <Chip
              key={hour}
              pressed={hour === time}
              taken={isTaken}
              aria-label={isTaken ? `${hour}${text.taken}` : undefined}
              onClick={() => setTime(hour)}
            >
              {hour}
            </Chip>
          );
        })}
      </div>
    </fieldset>
  );
}

export function PickedStations({ text }: { text: Copy["chip"] }) {
  const [picked, setPicked] = useState(["20", "21", "22"]);
  const list = useRef<HTMLDivElement>(null);

  function remove(number: string) {
    const next = picked.indexOf(number);
    flushSync(() => setPicked(picked.filter((other) => other !== number)));
    const buttons = list.current?.querySelectorAll("button") ?? [];
    (buttons[Math.min(next, buttons.length - 1)] ?? list.current)?.focus();
  }

  return (
    <div
      ref={list}
      role="group"
      aria-label={text.picked}
      tabIndex={-1}
      className="flex flex-wrap items-center gap-2"
    >
      <StationChip number="07" />
      <StationChip number="P6" />
      <span aria-hidden="true" className="mx-2 h-8 w-0.5 bg-metal" />
      {picked.map((number) => (
        <RemovableStationChip
          key={number}
          number={number}
          removeLabel={`${text.remove} ${number}`}
          onRemove={() => remove(number)}
        />
      ))}
    </div>
  );
}

export function Duration({ text }: { text: Copy["stepper"] }) {
  const [hours, setHours] = useState(2);
  return (
    <Stepper
      label={text.label}
      value={hours}
      valueText={text.hours[hours] ?? ""}
      min={1}
      max={6}
      lessLabel={text.less}
      moreLabel={text.more}
      onChange={setHours}
    />
  );
}
