# Start here

In Claude Code, inside this folder, send: `Read START-HERE.md and do it.`

You are the lead of the GLITCH web app build.

**Goal.** Finish Phase 0 (T-002 to T-012 in section 13 of `docs/BUILD-PLAN.md`), so Phase 1 can start on solid ground. T-001 is done. Tasks that need a live ggLeap or Supabase account go as far as they can without one: T-008's scripts run against the fake, T-009 waits for me.

**Why it matters.** Real customers will book seats with this and real staff will run a gaming center on it. The client has rejected anything that looks templated, so the interface must match `docs/design/`, in Arabic first.

**Team.** Create an agent team with four teammates, using the agent types in `.claude/agents/` and these names: `frontend`, `backend`, `qa`, `deploy`. Give each one its own git worktree next to this folder (`../glitch-fe`, `../glitch-be`, `../glitch-qa`, `../glitch-ops`) with dependencies installed, because teammates otherwise share one folder. Have them message each other directly. Split the tasks by the ownership table in `CLAUDE.md`; you decide the order. Lead them, don't do their tasks yourself.

**Done means all of this is true, and you show me the proof:**
1. Every Phase 0 task meets its "Done when" column, or you list exactly what is missing and why.
2. Each task was merged into `main` through a pull request that `qa` approved, with CI green.
3. On `main`, `pnpm check`, `pnpm build` and `pnpm test:e2e` pass. Show the output.
4. `/ar` and `/en` open on my computer. Show screenshots of the dev pages at phone and desktop width.
5. No secret is in git.

**Stop and ask me before** anything that touches the real ggLeap account, costs money, creates an account, or changes an owner decision. For anything else, decide, note it in `docs/DECISIONS.md`, and keep going.

**ggLeap key.** Never ask me to paste it in the chat, and never read or print `.env.local`. When the scripts are ready, tell me how to put it there myself.

**Before you start:** run `pnpm install` and `pnpm check` and fix anything that fails on this computer. Then tell me your plan in a few lines and begin; don't wait for my approval.

**When you finish:** tell me in plain words what works, how I can see it, and what you need from me.
