import { notFound } from "next/navigation";

export const isLiveSite = () => process.env.VERCEL_ENV === "production";

/**
 * Every dev page calls this first. The layout's own check does not stop the page inside it from
 * rendering, and its words would end up in the source of the 404.
 */
export function closedOnLiveSite(): void {
  if (isLiveSite()) notFound();
}
