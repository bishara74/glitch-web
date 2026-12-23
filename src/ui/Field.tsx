import { type ComponentProps, useId } from "react";
import { cut } from "./cut";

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
}

export function Field({
  label,
  hint,
  error,
  leftToRight = false,
  className = "",
  ...input
}: FieldProps) {
  const ownId = useId();
  const id = input.id ?? ownId;
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return (
    <div className={`grid min-w-0 gap-1.5 ${className}`}>
      <label htmlFor={id} className="type-note font-semibold">
        {label}
      </label>
      <span
        className={`field block bg-surface in-data-surface:bg-bg ${error ? "cut-edge-danger" : ""} cut-edge ${cut("md", { ring: "within" })}`}
      >
        <input
          type="text"
          {...input}
          id={id}
          dir={leftToRight ? "ltr" : input.dir}
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
          className={`type-ui block min-h-13 w-full bg-transparent px-3.5 font-medium placeholder:text-ink-muted ${
            leftToRight ? "rtl:text-end" : ""
          }`}
        />
      </span>
      {/* Always there, so a screen reader is already listening when an error arrives. */}
      <div aria-live="polite" className="-mt-1.5 not-empty:mt-0">
        {error && (
          <p id={`${id}-error`} className="type-small font-medium text-danger">
            {error}
          </p>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="type-small text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
