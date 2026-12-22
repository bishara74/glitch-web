# Decisions made while building

One or two lines each, newest last.

- 2026-12-22 · Stack pinned at T-001: Next.js 16.5.3, React 19.3.1, Tailwind 4.3, TypeScript (strict), Vitest 5.1, Playwright 1.66, Zod 4.6, pnpm 10.28, Node 22.
- 2026-12-22 · Skills for the team are text-only copies in `.claude/skills/` (see its SOURCES.md); no third-party scripts or hooks are installed.
- 2026-12-22 · The build moved to Claude Code on the developer's computer, run by an orchestrator session with four specialist subagents (agent teams do not run in the desktop app). Spike output is committed sanitised under `fixtures/ggleap/`; raw output stays out of git.
- 2026-12-23 · `pnpm check` runs its four parts at once with pnpm's pattern run. Never add `--no-bail` to it: pnpm then exits 0 even when a part failed.
- 2026-12-23 · CI: five jobs on a runner pinned to Ubuntu 24.04. The database job runs only when `supabase/migrations` holds a .sql file; the secret scan job answers that, since a job of its own would cost a billed minute.
- 2026-12-23 · gitleaks 8.30.1 and Supabase CLI 3.6.0 are downloaded from their GitHub releases and checked against a SHA-256 in the workflow. 3.6.0 because newer ones were days old. Leave `SUPABASE_INTERNAL_IMAGE_REGISTRY` unset: setting it turns off the CLI's fallback when a registry limits us.
- 2026-12-23 · The local stack has Realtime off until T-021, and Storage, Edge Functions and Analytics off for good. Google sign-in reads `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`. `supabase/config.toml` is never pushed to a hosted project.
