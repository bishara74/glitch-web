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

/** Signal bars, with a cross where the strongest should be. */
export function OfflineIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 20v-5M11 20V9M18 20v-4" />
      <path d="M15 5l6 6M21 5l-6 6" />
    </Icon>
  );
}

export function PhoneIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 4h4l2 5-2.500 1.500a11 11 0 005 5L15 13l5 2v4h-3A13 13 0 014 7z" />
    </Icon>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3l9 9-9 9-9-9z" />
      <path d="M12 8v4h3" />
    </Icon>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 4l9 16H3z" />
      <path d="M12 10v4M12 16v2" />
    </Icon>
  );
}

export function DoneIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12l5 5 9-10" />
    </Icon>
  );
}
