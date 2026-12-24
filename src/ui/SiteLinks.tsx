"use client";

import { Link, usePathname } from "@/i18n/navigation";

export interface SiteLink {
  href: string;
  label: string;
}

/**
 * The pages of the site, on a desktop only. An amber line marks the open one. The padding that the
 * margin takes back makes each word a 44px target without moving it.
 */
export function SiteLinks({ links }: { links: SiteLink[] }) {
  const pathname = usePathname();
  // The booking page is both the home page and `/book`.
  const path = pathname === "/book" ? "/" : pathname;
  return links.map(({ href, label }) => (
    <Link
      key={href}
      href={href}
      aria-current={path === href ? "page" : undefined}
      className="type-text -mx-2.5 flex min-h-11 min-w-11 items-center justify-center px-2.5 decoration-amber decoration-2 underline-offset-8 hover:text-amber aria-[current=page]:underline max-lg:hidden"
    >
      {label}
    </Link>
  ));
}
