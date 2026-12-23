import type { Metadata } from "next";
import type { ReactNode } from "react";
import { closedOnLiveSite } from "./closedOnLiveSite";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Dev pages are built everywhere except for the live site, where they are a 404. */
export default function DevLayout({ children }: { children: ReactNode }) {
  closedOnLiveSite();
  return children;
}
