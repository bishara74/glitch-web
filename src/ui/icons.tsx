import type { ReactNode } from "react";

/* 2px square-cut lines on a 24px grid, as on the canvas. Always beside or inside a name. */
function Icon({ size = 22, className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className={`flex-none ${className ?? ""}`}
    >
      {children}
    </svg>
  );
}

export interface IconProps {
  size?: number;
  className?: string;
}

/** Points to where the reader came from: left in English, right in Arabic. */
export function BackIcon({ className, ...props }: IconProps) {
  return (
    <Icon {...props} className={`rtl:-scale-x-100 ${className ?? ""}`}>
      <path d="M15 5l-7 7 7 7" />
    </Icon>
  );
}

export function AccountIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 3h8v8H8z" />
      <path d="M4 21v-3l3-4h10l3 4v3" />
    </Icon>
  );
}

export function MinusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12h14" />
    </Icon>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12h14M12 5v14" />
    </Icon>
  );
}

/** Signal bars, with a cross where the strongest should be. */
export function OfflineIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 20v-5M11 20V9M18 20v-4" />
      <path d="M15 5l6 6M21 5l-6 6" />
    </Icon>
  );
}
