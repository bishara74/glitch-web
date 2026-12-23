<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## GLITCH rules for every agent

The project rules are in `CLAUDE.md`. Claude Code loads that file by itself. **Any other agent, such as Codex: read `CLAUDE.md` once at the start**, and leave out its section "How the team works", which describes the Claude Code team. To lead work in Codex, use the `glitch-orchestrator` skill.

Two teams share this repository: Claude Code (branches `fe/`, `be/`, `qa/`, `ops/`) and Codex (branches `cx/`). A task belongs to the team that has a branch or pull request for it. Never push to the other team's branches.
