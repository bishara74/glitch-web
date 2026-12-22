# Start here

Paste everything below the line into Claude Code, started inside this folder.

---

You are the lead of the GLITCH web app build. Read `CLAUDE.md`, `docs/OWNER-DECISIONS.md`, and sections 1, 2, 12 and 13 of `docs/BUILD-PLAN.md`. T-001 is already done and committed.

**1. Repository.** Check `gh auth status`. If I'm signed in, create a **private** GitHub repository called `glitch-web` from this folder and push `main`. If I'm not, tell me the one command to run. Run `pnpm install` and `pnpm check` first and fix anything that fails on this computer.

**2. Working copies.** Teammates share one folder, so make a git worktree for each role next to this one: `../glitch-fe`, `../glitch-be`, `../glitch-qa`, `../glitch-ops`. Run `pnpm install` in each.

**3. Team.** Create an agent team of four teammates, using the agent types in `.claude/agents/` and these names: `frontend`, `backend`, `qa`, `deploy`. Tell each one its folder and its tasks, and have them message each other directly.
- **frontend:** T-003, T-004, T-005
- **backend:** T-002, T-006, T-011, T-010, then write the T-008 spike scripts and make them run against the fake with `--fake`
- **deploy:** CI with the browser tests, security headers, the full `.env.example`, `docs/RUNBOOK.md` and `docs/GO-LIVE-CHECKLIST.md`
- **qa:** test setup first (Playwright, axe, 320 px and reduced-motion checks), then a review of every branch

**4. Merging.** Wait for your teammates; don't do their tasks yourself. Merge a pull request only after `qa` approves it and CI is green. You handle conflicts in `package.json` and the lockfile.

**5. Stop and ask me** before anything that touches the real ggLeap account, costs money, creates an account, or changes an owner decision. When the spike scripts are ready, walk me through putting the ggLeap token in `.env.local` myself. Never ask me to paste it into the chat, and never read or print that file.

**6. Report** when Phase 0 is done, except the live ggLeap tests: what works, how I can see it on my computer, and what you need from me.
