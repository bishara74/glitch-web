import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

/** Links and paths without the language in front: `<Link href="/book">` goes to /ar/book. */
export const { Link, usePathname, useRouter, redirect, getPathname } = createNavigation(routing);
