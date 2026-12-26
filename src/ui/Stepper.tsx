"use client";

import type { ReactNode } from "react";

interface StepperProps {
  /** Names the pair of buttons: "How long". */
  label: string;
  value: number;
  /** The value in words: "ساعتين". Read out after every change. */
  valueText: string;
  min: number;
  max: number;
  step?: number;
  lessLabel: string;
  moreLabel: string;
  /** "−" looks as usual at the shortest, as the booking panel draws it. It still does nothing. */
  plainAtMin?: boolean;
  onChange: (value: number) => void;
}

interface StepButtonProps {
  label: string;
  atLimit: boolean;
  isPlain?: boolean;
  onPress: () => void;
  children: ReactNode;
}

/* At the limit it stays in the tab order: a button that vanishes from under a finger or a
   keyboard leaves its reader nowhere. */
function StepButton({ label, atLimit, isPlain, onPress, children }: StepButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={atLimit || undefined}
      onClick={() => {
        if (!atLimit) onPress();
      }}
      className={`type-step edge grid size-11 flex-none place-items-center lg:type-step-lg ${
        atLimit && !isPlain
          ? "bg-transparent text-line"
          : "press cursor-pointer bg-surface text-ink hover:bg-line-quiet"
      }`}
    >
      {children}
    </button>
  );
}

export function Stepper(props: StepperProps) {
  const { label, value, valueText, min, max, step = 1, onChange } = props;
  // The value can lie outside the limits: they move when a nearby booking shortens the evening.
  const change = (next: number) => onChange(Math.min(max, Math.max(min, next)));
  return (
    <div
      role="group"
      aria-label={label}
      className="flex w-fit max-w-full items-center gap-1 bg-surface-raised p-1"
    >
      <StepButton
        label={props.lessLabel}
        atLimit={value <= min}
        isPlain={props.plainAtMin}
        onPress={() => change(value - step)}
      >
        −
      </StepButton>
      <span
        aria-live="polite"
        className="type-text-strong min-w-19 text-center lg:min-w-18 lg:px-1"
      >
        {valueText}
      </span>
      <StepButton
        label={props.moreLabel}
        atLimit={value >= max}
        onPress={() => change(value + step)}
      >
        +
      </StepButton>
    </div>
  );
}
