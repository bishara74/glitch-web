# Decisions made while building

One or two lines each, newest last.

- 2026-12-22 · Stack pinned at T-001: Next.js 16.5.3, React 19.3.1, Tailwind 4.3, TypeScript (strict), Vitest 5.1, Playwright 1.66, Zod 4.6, pnpm 10.28, Node 22.
- 2026-12-22 · Skills for the team are text-only copies in `.claude/skills/` (see its SOURCES.md); no third-party scripts or hooks are installed.
- 2026-12-22 · The build moved to Claude Code on the developer's computer, run by an orchestrator session with four specialist subagents (agent teams do not run in the desktop app). Spike output is committed sanitised under `fixtures/ggleap/`; raw output stays out of git.
- 2026-12-23 · T-003 · Font files come from the `@fontsource` packages 5.3.1 (OFL), cut down by `src/fonts/subset.py` (hinting dropped). Arabic and Latin are joined in one file per weight, so digits and ₪ inside Arabic text match the canvas. Missing characters: add them in the script and rebuild.
- 2026-12-23 · T-003 · next/font can't preload per language, so its own preload is off and the layout preloads `firstPaintFonts`. English also preloads Chakra 500, its body weight, which the plan left out. Font file names must hold no hyphen, or each preloaded font downloads twice (an e2e test guards this).
- 2026-12-23 · T-003 · Text sizes are rem, spacing is px (`p-4` = 16px = `space-4`), so 200% text on a 320px phone keeps its room.
- 2026-12-23 · T-003 · The cut goes on through `cut()` only. On focus the clip opens a 2px amber band that follows the cut; boxes around an `<input>` use `ring: "within"`.
- 2026-12-23 · T-003 · Dev pages are a 404 when the build has `VERCEL_ENV=production`, decided at build time. A check per request would answer 200, because Cache Components sends the page shell first.
- 2026-12-23 · T-003 · Wording on `/dev` pages lives beside the page, not in `messages/`: customers never see it.
- 2026-12-22 · T-002: the environment is checked when the server starts (`src/instrumentation.ts`), not during the build. The check ends the process itself, because `next start` only logs an error thrown there. So `pnpm dev` and `pnpm start` need every required variable. Values are trimmed; property names equal the variable names; `FAKE_GGLEAP` stays the text "0" or "1".
- 2026-12-22 · T-002: browser code imports `src/lib/env.public.ts`, never `env.ts`. A public value missing at build time throws when a page first uses it, naming the variable.
- 2026-12-22 · T-002: two extra checks: `GGLEAP_BASE_URL` must be https except on localhost (the token travels there), and a Supabase secret key (`sb_secret_…`, or an old-style `service_role` JWT) in the publishable slot is refused.
- 2026-12-23 · Browser tests always start their own server and never reuse a running one, which may hold real keys. In the main project folder they use port 3090, so a developer's `pnpm dev` on 3000 can stay open. Their server gets made-up values; only with `SUPABASE_LOCAL=1` do the three Supabase values come from the real environment, and then the address must be on this computer.
- 2026-12-23 · `pnpm check` runs its four parts at once with pnpm's pattern run. Never add `--no-bail` to it: pnpm then exits 0 even when a part failed.
- 2026-12-23 · CI: five jobs on a runner pinned to Ubuntu 24.04. The database job runs only when `supabase/migrations` holds a .sql file; the secret scan job answers that, since a job of its own would cost a billed minute.
- 2026-12-23 · gitleaks 8.30.1 and Supabase CLI 3.6.0 are downloaded from their GitHub releases and checked against a SHA-256 in the workflow. 3.6.0 because newer ones were days old. Leave `SUPABASE_INTERNAL_IMAGE_REGISTRY` unset: setting it turns off the CLI's fallback when a registry limits us.
- 2026-12-23 · The local stack has Realtime off until T-021, and Storage, Edge Functions and Analytics off for good. Google sign-in reads `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`. `supabase/config.toml` is never pushed to a hosted project.
- 2026-12-23 · T-003 · Neither Noto Kufi nor Chakra Petch has ₪, so both headline stacks end in IBM Plex Sans Arabic before `sans-serif`, as the canvas does. `tokens.json` lacks it; the test allows only this addition.
- 2026-12-23 · T-003 · Tailwind's default text sizes are off. Sizes the canvas uses beyond `tokens.json` are named styles (`type-headline`, `type-body` and so on) in the "From the canvas" block of `tokens.css`. Near-twins share one: 16/24 is `type-ui`, 14/20 is `type-note`, 15/20 and 15/22 are `type-body`, 13/20 is `type-small`, the desktop main button (18/24) is `type-action` (17/24), and one-floor map numbers (14/16) are `type-number-map` (13/16).
- 2026-12-23 · T-003 · Tailwind reads classes from `src/` only, tests excluded. `offBrand.test.ts` fails on what Tailwind can't switch off: rounded-full with a variant, arbitrary corners, raw colours and token overrides.
- 2026-12-23 · T-003 · On a cut element draw edges with `inset-ring`, never `border`, and put `overflow-hidden` on an inner element: both break the diagonal of the focus ring.
- 2026-12-23 · T-003 · Seat numbers are always Chakra Petch. The desktop canvas sets its Arabic seat chips in IBM Plex; we follow the phone canvas instead.
- 2026-12-23 · T-003 · Type styles never use the `font:` shorthand: Tailwind would write it last, and `font-semibold` or `leading-*` beside a type style would do nothing.
