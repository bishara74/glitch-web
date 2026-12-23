import { formatStation } from "@/i18n/format";
import { cut } from "@/ui/cut";

const pcs = Array.from({ length: 34 }, (_, index) => formatStation(index + 1));
const consoles = Array.from({ length: 7 }, (_, index) => `P${index + 1}`);
/* Three friends side by side, in the middle of the wall. */
const picked = ["17", "18", "19"];

function Row({ stations }: { stations: string[] }) {
  return (
    <div className="grid grid-cols-7 gap-1.5 lg:gap-3">
      {stations.map((station) => (
        <span
          key={station}
          className={`type-number-map relative grid aspect-square place-items-center rounded-1 lg:type-number-chip-lg ${
            picked.includes(station)
              ? "station-lit z-1 bg-amber text-on-amber"
              : "text-ink-muted inset-ring inset-ring-metal"
          }`}
        >
          {station}
        </span>
      ))}
    </div>
  );
}

/** The center's 41 stations as a picture. It is not the map and says nothing about what is free. */
export function StationWall() {
  return (
    <div
      aria-hidden="true"
      dir="ltr"
      className={`grid gap-4 bg-surface p-2 pb-5 sm:p-4 sm:pb-6 lg:gap-8 lg:p-8 ${cut("lg")}`}
    >
      <Row stations={pcs} />
      <Row stations={consoles} />
    </div>
  );
}
