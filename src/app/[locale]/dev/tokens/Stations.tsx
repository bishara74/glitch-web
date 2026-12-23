import { cut } from "@/ui/cut";
import { type Copy, usageOf } from "./copy";
import { numberStyle, radii } from "./design";
import { Value } from "./Value";

type State = keyof Copy["states"];

const paint: Record<State, string> = {
  free: "text-ink inset-ring-[1.5px] inset-ring-line",
  booked:
    "text-ink-muted inset-ring inset-ring-hatch bg-[repeating-linear-gradient(135deg,var(--color-hatch)_0_2px,transparent_2px_5px)]",
  playing: "bg-metal text-ink",
  picked: "bg-amber text-on-amber",
};

/* One VIP room on a busy evening. */
const room: State[] = [
  "free",
  "free",
  "booked",
  "booked",
  "playing",
  "free",
  "picked",
  "picked",
  "free",
  "playing",
];

function Key({ text }: { text: Copy }) {
  return (
    <ul className="type-small flex flex-wrap gap-x-6 gap-y-2 text-ink-muted">
      {(["free", "booked", "playing", "picked"] as const).map((state) => (
        <li key={state} className="flex items-center gap-2">
          <span aria-hidden="true" className={`size-4 ${paint[state]}`} />
          {text.states[state]}
        </li>
      ))}
    </ul>
  );
}

export function Stations({ text }: { text: Copy }) {
  return (
    <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-[2fr_1fr]">
      <div className={`bg-surface p-4 lg:p-8 ${cut("lg")}`}>
        {/* Like the map, the room keeps its left-to-right order in both languages. */}
        <div aria-hidden="true" dir="ltr" className="mb-6 grid grid-cols-5 gap-2 lg:gap-3">
          {room.map((state, index) => (
            <span
              key={index}
              className={`type-number grid h-14 place-items-center rounded-1 lg:h-18 ${paint[state]}`}
            >
              {String(index + 1).padStart(2, "0")}
            </span>
          ))}
        </div>
        <Key text={text} />
      </div>
      <dl className="grid gap-4">
        {numberStyle.map((style) => (
          <div key={style.name}>
            <dt>
              <Value strong>{`type-${style.name}`}</Value>
            </dt>
            <dd className="flex flex-wrap gap-x-3">
              <Value>{style.spec}</Value>
              <span className="type-small text-ink-muted">{usageOf(text, style.name)}</span>
            </dd>
          </div>
        ))}
        {radii.map((radius) => (
          <div key={radius.name}>
            <dt>
              <Value strong>{radius.name}</Value>
            </dt>
            <dd>
              <Value>{radius.value}</Value>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
