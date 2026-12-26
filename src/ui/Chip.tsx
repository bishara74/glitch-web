import type { ComponentProps } from "react";

interface ChipProps extends Omit<ComponentProps<"button">, "aria-pressed" | "disabled"> {
  pressed: boolean;
  /** Cannot be chosen, such as a time that is booked. Say why in aria-label: "18:00, taken". */
  taken?: boolean;
}

const free =
  "press cursor-pointer bg-surface-raised text-ink inset-ring inset-ring-line hover:bg-line-quiet";
const chosen = "press cursor-pointer bg-white text-on-amber";
const unavailable =
  "bg-[repeating-linear-gradient(135deg,var(--color-line-quiet)_0_2px,transparent_2px_7px)] text-ink-muted line-through inset-ring inset-ring-metal";

/** A time, a number of controllers. The chosen one is white: amber is for stations. */
export function Chip({ pressed, taken = false, className = "", onClick, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      {...rest}
      aria-pressed={pressed}
      // Not `disabled`: a time can pass while the keyboard is on it, and focus has to stay.
      aria-disabled={taken || undefined}
      tabIndex={taken ? -1 : undefined}
      onClick={taken ? undefined : onClick}
      className={`type-choice selectable edge grid min-h-12 min-w-11 place-items-center px-1 py-1.5 lg:type-choice-lg ${
        taken ? unavailable : pressed ? chosen : free
      } ${className}`}
    />
  );
}

const station =
  "type-number-chip edge grid min-h-12 min-w-12 place-items-center rounded-1 bg-amber px-2 text-on-amber lg:type-number-chip-lg lg:min-h-13 lg:min-w-13 lg:px-2.5";

/** A picked station, in amber. Chakra Petch on a phone, the language's text font on a desktop. */
export function StationChip({ number }: { number: string }) {
  return <span className={station}>{number}</span>;
}

interface RemovableStationProps {
  number: string;
  /** "Remove station 07". */
  removeLabel: string;
  onRemove: () => void;
}

/**
 * A picked station that a press takes off the list. The button goes away with it, so `onRemove`
 * should move focus to the next station, or to the list when none is left.
 */
export function RemovableStationChip({ number, removeLabel, onRemove }: RemovableStationProps) {
  return (
    <button
      type="button"
      aria-label={removeLabel}
      onClick={onRemove}
      className={`${station} press cursor-pointer`}
    >
      {number}
    </button>
  );
}

const takenStation =
  "type-number-chip edge press flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1.5 px-2 text-ink-muted inset-ring inset-ring-metal bg-[repeating-linear-gradient(135deg,var(--color-line-quiet)_0_2px,transparent_2px_7px)]";

/** A picked station that somebody else has taken: hatched, and a press takes it off the list. */
export function TakenStationChip({ number, removeLabel, onRemove }: RemovableStationProps) {
  return (
    <button type="button" aria-label={removeLabel} onClick={onRemove} className={takenStation}>
      <span className="line-through">{number}</span>
      <span aria-hidden="true" className="type-legend text-ink">
        ×
      </span>
    </button>
  );
}
