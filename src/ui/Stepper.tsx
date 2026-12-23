"use client";

import type { ReactNode } from "react";
import { MinusIcon, PlusIcon } from "./icons";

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
  onChange: (value: number) => void;
}

interface StepButtonProps {
  label: string;
  atLimit: boolean;
  onPress: () => void;
  children: ReactNode;
}

/* At the limit it stays in the tab order: a button that vanishes from under a finger or a
   keyboard leaves its reader nowhere. */
function StepButton({ label, atLimit, onPress, children }: StepButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={atLimit || undefined}
      onClick={() => {
        if (!atLimit) onPress();
      }}
      className={`edge grid size-11 flex-none place-items-center ${
        atLimit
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
        onPress={() => change(value - step)}
      >
        <MinusIcon size={20} />
      </StepButton>
      <span aria-live="polite" className="type-ui min-w-19 px-1 text-center font-semibold">
        {valueText}
      </span>
      <StepButton
        label={props.moreLabel}
        atLimit={value >= max}
        onPress={() => change(value + step)}
      >
        <PlusIcon size={20} />
      </StepButton>
    </div>
  );
}
