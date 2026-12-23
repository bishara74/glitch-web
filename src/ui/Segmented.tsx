"use client";

import { type ReactNode, useId } from "react";
import { cut } from "./cut";

interface SegmentedProps<Value extends string> {
  /** Names the group for screen readers. The canvas shows no title above it. */
  label: string;
  options: readonly { value: Value; label: ReactNode }[];
  /** null while nothing is chosen. */
  value: Value | null;
  onChange: (value: Value | null) => void;
  /** Pressing the chosen one again clears it, as in the map's filters. */
  clearable?: boolean;
  /** With `clearable`, read out on the chosen one: "Press again to clear". */
  clearHint?: string;
  className?: string;
}

/** One choice out of two or three. Arrow keys move between them, in the direction they point. */
export function Segmented<Value extends string>({
  label,
  options,
  value,
  onChange,
  clearable = false,
  clearHint,
  className = "",
}: SegmentedProps<Value>) {
  const name = useId();
  const hinted = clearable && Boolean(clearHint);
  return (
    <fieldset
      className={`flex min-w-0 flex-wrap gap-1 bg-surface-raised p-1 ${cut("sm", { ring: "within" })} ${className}`}
    >
      <legend className="sr-only">{label}</legend>
      {hinted && (
        <span id={`${name}-hint`} hidden>
          {clearHint}
        </span>
      )}
      {options.map((option) => (
        <label
          key={option.value}
          className="type-choice press selectable relative grid min-h-11 min-w-min flex-1 cursor-pointer place-items-center px-2 py-3 text-center text-ink-muted lg:type-choice-lg hover:text-ink has-checked:bg-white has-checked:text-on-amber has-[:focus-visible:not(:checked)]:inset-ring-2 has-[:focus-visible:not(:checked)]:inset-ring-ink"
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            aria-describedby={hinted && value === option.value ? `${name}-hint` : undefined}
            onChange={() => onChange(option.value)}
            onClick={() => {
              if (clearable && value === option.value) onChange(null);
            }}
            // Browsers ignore Space on a chosen radio button, so a keyboard could not clear it.
            onKeyUp={(event) => {
              if (event.key !== " " || !clearable || value !== option.value) return;
              event.preventDefault();
              onChange(null);
            }}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
