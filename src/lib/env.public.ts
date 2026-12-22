/**
 * The values the browser may know. Client components import this file, never
 * `env.ts`, which holds the server's names and Zod.
 *
 * Next.js copies each value into the code when the app is built, and only where
 * the full `process.env.NEXT_PUBLIC_…` expression is written out. A change
 * therefore needs a new build. The server checks the format in `env.ts`.
 */
function present(name: string, value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) throw new Error(`${name} is missing. Set it, then build the app again.`);
  return trimmed;
}

// Getters, so a build without these values fails only if a page really uses one.
export const publicEnv = {
  get NEXT_PUBLIC_SITE_URL() {
    return present("NEXT_PUBLIC_SITE_URL", process.env.NEXT_PUBLIC_SITE_URL);
  },
  get NEXT_PUBLIC_SUPABASE_URL() {
    return present("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
  },
  get NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY() {
    return present(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    );
  },
};
