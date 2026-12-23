"use client";

import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Link } from "@/i18n/navigation";
import { cut } from "./cut";

/**
 * main: the one amber action of a screen. secondary: next to it. quiet: an underlined word.
 * danger: takes something away. Its label names the thing: "Cancel booking 4821", never "Delete".
 */
export type ButtonKind = "main" | "secondary" | "quiet" | "danger";

const shape: Record<ButtonKind, string> = {
  main: `type-action edge min-h-13 px-5.5 py-3 lg:type-action-lg lg:min-h-14 ${cut("md")}`,
  secondary: "type-text-strong edge min-h-13 px-5 py-3",
  danger: "type-text-strong edge min-h-13 px-5 py-3",
  quiet: "type-link min-h-11 px-1 underline underline-offset-4",
};

const paint: Record<ButtonKind, string> = {
  main: "bg-amber text-on-amber",
  secondary:
    "bg-surface-raised text-ink inset-ring inset-ring-line [&:not([aria-disabled])]:hover:bg-line-quiet",
  // White words: red ones on charcoal are 4.49:1, a hair under what readers need.
  danger: "text-ink inset-ring-2 inset-ring-danger [&:not([aria-disabled])]:hover:bg-line-quiet",
  quiet: "text-ink decoration-1 hover:decoration-2",
};

const unavailablePaint: Record<ButtonKind, string> = {
  main: "bg-surface-raised text-ink-muted",
  secondary: "bg-surface-raised text-ink-muted inset-ring inset-ring-metal",
  danger: "bg-surface-raised text-ink-muted inset-ring inset-ring-metal",
  quiet: "text-ink-muted no-underline",
};

function look(kind: ButtonKind, unavailable: boolean, className = ""): string {
  const colours = unavailable ? unavailablePaint[kind] : `press cursor-pointer ${paint[kind]}`;
  return `inline-grid place-items-center text-center ${shape[kind]} ${colours} ${className}`;
}

interface ButtonProps extends Omit<ComponentProps<"button">, "disabled" | "aria-disabled"> {
  kind?: ButtonKind;
  /** Work is under way. Inside a <form action> the button finds this out by itself. */
  busy?: boolean;
  /**
   * Why the button cannot be used now, as "Pick a station first". It stands in for the label and
   * the button stays reachable, so everyone can find out what is missing.
   */
  unavailable?: string;
}

/** While busy or unavailable it ignores presses, also the Enter key in a form it submits. */
export function Button({
  kind = "main",
  busy = false,
  unavailable,
  className,
  children,
  onClick,
  type = "button",
  ...rest
}: ButtonProps) {
  const { pending } = useFormStatus();
  const working = busy || (pending && type === "submit");
  const resting = working || Boolean(unavailable);

  function press(event: MouseEvent<HTMLButtonElement>) {
    if (resting) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onClick?.(event);
  }

  return (
    <button
      {...rest}
      type={type}
      onClick={press}
      aria-disabled={resting || undefined}
      aria-busy={working || undefined}
      className={`${look(kind, Boolean(unavailable), className)} ${working ? "working" : ""}`}
    >
      {unavailable ?? children}
    </button>
  );
}

interface ButtonLinkProps extends ComponentProps<typeof Link> {
  kind?: ButtonKind;
}

/** Looks like a Button and goes to a page. The address has no language: `href="/book"`. */
export function ButtonLink({ kind = "main", className, ...rest }: ButtonLinkProps) {
  return <Link {...rest} className={look(kind, false, className)} />;
}

interface IconButtonProps extends Omit<ComponentProps<"button">, "children" | "aria-label"> {
  /** What it does, for people who cannot see the icon. */
  label: string;
  icon: ReactNode;
  /** plain: the icon alone, for the arrow in a header. */
  plain?: boolean;
}

export function IconButton({ label, icon, plain, className = "", ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      className={`press edge grid size-11 flex-none cursor-pointer place-items-center text-ink hover:bg-line-quiet ${
        plain ? "" : "bg-surface-raised"
      } ${className}`}
    >
      {icon}
    </button>
  );
}
