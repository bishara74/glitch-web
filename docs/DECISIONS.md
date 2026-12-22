# Decisions made while building

One or two lines each, newest last.

- 2026-12-22 · Stack pinned at T-001: Next.js 16.5.3, React 19.3.1, Tailwind 4.3, TypeScript (strict), Vitest 5.1, Playwright 1.66, Zod 4.6, pnpm 10.28, Node 22.
- 2026-12-22 · Skills for the team are text-only copies in `.claude/skills/` (see its SOURCES.md); no third-party scripts or hooks are installed.
- 2026-12-22 · The build moved to Claude Code on the developer's computer, run by an orchestrator session with four specialist subagents (agent teams do not run in the desktop app). Spike output is committed sanitised under `fixtures/ggleap/`; raw output stays out of git.
- 2026-12-22 · T-002: the environment is checked when the server starts (`src/instrumentation.ts`), not during the build. The check ends the process itself, because `next start` only logs an error thrown there. So `pnpm dev` and `pnpm start` need every required variable. Values are trimmed; property names equal the variable names; `FAKE_GGLEAP` stays the text "0" or "1".
- 2026-12-22 · T-002: browser code imports `src/lib/env.public.ts`, never `env.ts`. A public value missing at build time throws when a page first uses it, naming the variable.
- 2026-12-22 · T-002: two extra checks: `GGLEAP_BASE_URL` must be https except on localhost (the token travels there), and a Supabase secret key (`sb_secret_…`, or an old-style `service_role` JWT) in the publishable slot is refused.
- 2026-12-23 · Browser tests always start their own server and never reuse a running one, which may hold real keys. In the main project folder they use port 3090, so a developer's `pnpm dev` on 3000 can stay open. Their server gets made-up values; only with `SUPABASE_LOCAL=1` do the three Supabase values come from the real environment.
- 2026-12-23 · T-011: `src/server/ggleap/schemas.ts` follows ggLeap's public spec (linked by its documentation page). What the spec leaves out is marked `GUESS (Sx)`. Requests are strict, responses ignore extra fields, and an unknown machine state reads as `Unknown`.
- 2026-12-23 · T-011: where the spec is silent, the fake takes the reading that is harder for us: any 60 seconds count as the minute, consoles accept overlapping bookings, `Metadata` is not returned (a control route turns it on), deleted bookings stay listed, a refused sign-up is a 200 with `Errors`.
- 2026-12-23 · T-011: `/pos/gamepasses` cannot be read in the public API. Game passes come from `/pos/products/get-all`, as `Offers`.
