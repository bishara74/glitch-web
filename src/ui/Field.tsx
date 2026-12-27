import { type ComponentProps, useId } from "react";

interface FieldProps extends Omit<ComponentProps<"input">, "aria-invalid" | "aria-describedby"> {
  label: string;
  hint?: string;
  /**
   * What is wrong and how to fix it. Take it away as soon as the reader types (`onInput`), and
   * move focus to the first field with an error when a form is refused.
   */
  error?: string;
  /** Phone numbers, usernames, passwords: written left to right, on the side the page starts. */
  leftToRight?: boolean;
  /** Set in Chakra Petch, as the canvas does for the PC username. Other fields use IBM Plex. */
  brandFont?: boolean;
  /** The hint comes before the error, as on the PC password of the details screen. */
  hintFirst?: boolean;
}

export function Field({
  label,
  hint,
  error,
  leftToRight = false,
  brandFont = false,
  hintFirst = false,
  className = "",
  ...input
}: FieldProps) {
  const ownId = useId();
  const id = input.id ?? ownId;
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  const helper = hint && (
    <p id={`${id}-hint`} className="type-helper text-ink-muted">
      {hint}
    </p>
  );
  return (
    <div className={`grid min-w-0 gap-1.5 ${className}`}>
      <label htmlFor={id} className="type-label">
        {label}
      </label>
      <input
        type="text"
        {...input}
        id={id}
        dir={leftToRight ? "ltr" : input.dir}
        aria-invalid={error ? true : undefined}
        aria-describedby={described || undefined}
        className={`type-input edge block min-h-13 w-full bg-surface px-3.5 placeholder:text-ink-muted in-data-surface:bg-bg ${
          error ? "inset-ring-2 inset-ring-danger" : "inset-ring inset-ring-line"
        } ${leftToRight ? "rtl:text-end" : ""} ${brandFont ? "font-ui" : ""}`}
      />
      {hintFirst && helper}
      {/* Red words on charcoal are 4.49:1, too little: there the red edge says it and the words are
          white. The region is always there, so a screen reader is already listening when an error arrives.
          Empty, it is out of the flow and takes no gap. */}
      <div aria-live="polite" className="empty:absolute">
        {error && (
          <p id={`${id}-error`} className="type-error text-danger in-data-surface:text-ink">
            {error}
          </p>
        )}
      </div>
      {!hintFirst && helper}
    </div>
  );
}
