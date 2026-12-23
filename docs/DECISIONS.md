# Decisions made while building

One or two lines each, newest last.

- 2026-12-22 · Stack pinned at T-001: Next.js 16.5.3, React 19.3.1, Tailwind 4.3, TypeScript (strict), Vitest 5.1, Playwright 1.66, Zod 4.6, pnpm 10.28, Node 22.
- 2026-12-22 · Skills for the team are text-only copies in `.claude/skills/` (see its SOURCES.md); no third-party scripts or hooks are installed.
- 2026-12-22 · The build moved to Claude Code on the developer's computer, run by an orchestrator session with four specialist subagents (agent teams do not run in the desktop app). Spike output is committed sanitised under `fixtures/ggleap/`; raw output stays out of git.
- 2026-12-22 · T-002: the environment is checked when the server starts (`src/instrumentation.ts`), not during the build. The check ends the process itself, because `next start` only logs an error thrown there. So `pnpm dev` and `pnpm start` need every required variable. Values are trimmed; property names equal the variable names; `FAKE_GGLEAP` stays the text "0" or "1".
- 2026-12-22 · T-002: browser code imports `src/lib/env.public.ts`, never `env.ts`. A public value missing at build time throws when a page first uses it, naming the variable.
- 2026-12-22 · T-002: two extra checks: `GGLEAP_BASE_URL` must be https except on localhost (the token travels there), and a Supabase secret key (`sb_secret_…`, or an old-style `service_role` JWT) in the publishable slot is refused.
- 2026-12-23 · Browser tests always start their own server and never reuse a running one, which may hold real keys. In the main project folder they use port 3090, so a developer's `pnpm dev` on 3000 can stay open. Their server gets made-up values; only with `SUPABASE_LOCAL=1` do the three Supabase values come from the real environment, and then the address must be on this computer.
- 2026-12-23 · `pnpm check` runs its four parts at once with pnpm's pattern run. Never add `--no-bail` to it: pnpm then exits 0 even when a part failed.
- 2026-12-23 · CI: five jobs on a runner pinned to Ubuntu 24.04. The database job runs only when `supabase/migrations` holds a .sql file; the secret scan job answers that, since a job of its own would cost a billed minute.
- 2026-12-23 · gitleaks 8.30.1 and Supabase CLI 3.6.0 are downloaded from their GitHub releases and checked against a SHA-256 in the workflow. 3.6.0 because newer ones were days old. Leave `SUPABASE_INTERNAL_IMAGE_REGISTRY` unset: setting it turns off the CLI's fallback when a registry limits us.
- 2026-12-23 · The local stack has Realtime off until T-021, and Storage, Edge Functions and Analytics off for good. Google sign-in reads `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`. `supabase/config.toml` is never pushed to a hosted project.
- 2026-12-23 · T-011: `src/server/ggleap/schemas.ts` follows ggLeap's public spec (linked by its documentation page). What the spec leaves out is marked `GUESS (Sx)`. Requests are strict, responses ignore extra fields, and an unknown machine state reads as `Unknown`.
- 2026-12-23 · T-011: where the spec is silent, the fake takes the reading that is harder for us: any 60 seconds count as the minute, consoles accept overlapping bookings, `Metadata` is not returned (a control route turns it on), deleted bookings stay listed, a refused sign-up is a 200 with `Errors`.
- 2026-12-23 · Bookings sync: `/bookings/get-bookings` covers at most 2 days a call. While open, today and tomorrow are read every minute and the later days of the 7-day horizon every 10 minutes. T-010 and the sync jobs follow this.
- 2026-12-23 · Our booking code goes into the ggLeap booking's `Name` as well as `Metadata`, because the spec does not return `Metadata`. Matching after a timeout looks at `Name` first.
- 2026-12-23 · Moving a booking to a chosen seat uses `/bookings/update` with `Machines`. `/bookings/reassign-booked-machine` lets ggLeap pick the PC.
- 2026-12-23 · `X-Correlation-Id` is sent on `/users/create` and `/users/add-balance`. Top-ups are still never retried automatically until S10 proves it safe.
- 2026-12-23 · `/users/reset-password` always sends a `TemporaryPassword`. Without one the player signs in with no password.
- 2026-12-23 · User groups are read from `/user-groups/list_v2`; `/user-groups/list` is deprecated and is not in our schemas. Game passes are read from `/pos/products/get-all`, as `Offers`.
- 2026-12-23 · The fake's control routes are open on Preview: it holds only invented data, and `FAKE_GGLEAP=1` is refused in production.
