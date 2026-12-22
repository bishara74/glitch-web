# Start here

Works in the Claude desktop app (Code tab) and in the terminal.

1. Open the `glitch-web` folder. Leave **Worktree** off: the orchestrator needs the main folder, and each specialist gets its own copy by itself.
2. Pick **Opus 5.6** and **Auto** mode.
3. Send:

```
/orchestrator Finish Phase 0 (T-002 to T-012). T-001 is done. Tasks that need a live ggLeap or Supabase account go as far as they can without one: the T-008 scripts run against the fake, and T-009 waits for me. First run pnpm install, pnpm exec playwright install chromium and pnpm check, and fix anything that fails on this computer. Phase 0 is done when every task meets its "Done when" or you list what is missing and why, every pull request was approved by qa with CI green, and on main pnpm check, pnpm build and pnpm test:e2e pass. Show me the output, and screenshots of /ar and /en on phone and desktop.
```

To continue later, open a new session and send `/orchestrator`. It reads GitHub to see where the build stands.

You only talk to the orchestrator. Ready-made requests are in `PROMPTS.md`.
