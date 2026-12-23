# GLITCH web app — rules for every session

GLITCH (جلِتش) is a gaming center in Bethlehem: 34 PCs, 7 PS5s and one racing seat on two floors. This app lets customers pick their seats on a floor map and book them; ggLeap runs the center.

@AGENTS.md

## Read before you write code

1. `docs/OWNER-DECISIONS.md` — the owner's decisions. **They override everything else.**
2. `docs/BUILD-PLAN.md` — the full plan. Find your task in section 13 and read the sections it names.
3. `docs/design/` — the approved design (Version 3). Start with its `README.md` and the pictures in `screens/`. `Map.dc.html` is the floor map, `Main-phone.dc.html` the phone flow, `Desktop.dc.html` the desktop page, `tokens.json` the design tokens. For anything visual, these win over the plan.
4. `docs/WORK-SPLIT.md`: which team and which model does what right now.
5. `docs/FLOOR-PLANS.md`, `docs/ACCESSIBILITY.md`, `docs/GGLEAP-API.md`.
6. Next.js 16 has breaking changes: read the guide in `node_modules/next/dist/docs/` before using an API.

## Non-negotiables

- **Exactly the approved design.** The owner wants the app to look like the pictures in `docs/design/screens/`, not close to them. Compare side by side in both languages; `docs/design/README.md` says how, and which differences are allowed.
- **Arabic first.** RTL is the default; English is the second language. Every user-facing string lives in `messages/ar.json` and `messages/en.json`, with equal keys. Palestinian Arabic, as on the canvas. Western digits in both languages.
- **Brand.** Night `#0E1416`, charcoal `#1E282C`, metal `#3A464B`, white, amber `#FDAD07`. **Amber only for picked stations, glow and the main action.** The 45° cut bottom-left corner; no rounded corners. Fonts: Chakra Petch, Noto Kufi Arabic, IBM Plex Sans Arabic. Use tokens, never raw hex in components.
- **Accessibility** per `docs/ACCESSIBILITY.md`: 44 px targets, visible amber focus ring, `prefers-reduced-motion` branch for every animation, logical CSS properties only.
- **Secrets never in git.** The ggLeap token, Supabase service key, Twilio and WhatsApp keys live in `.env.local` (local) or the host's secret settings. `.env.example` lists names only.
- **The browser never calls ggLeap.** Everything goes through `src/server/ggleap` on the server.
- **TypeScript strict.** No `any`, no `!` on external data. Zod parses everything that crosses a boundary.
- **Small files.** Components under ~200 lines; one function, one job.
- **Tests with every task.** `pnpm check` (lint, types, format, unit) must pass before a pull request.
- **Decisions** made while building that the plan didn't fix go in `docs/DECISIONS.md`, one or two lines each.

## Checking and reporting

- While you work, run only the tests for the code you changed. Run `pnpm check` and `pnpm build` once before the pull request. Check more than that only for database migrations, booking rules, prices, sign-in and anything touching ggLeap.
- Run slow commands that don't depend on each other at the same time.
- Show evidence, not claims: the command and its output, or a screenshot next to the design.
- Say in a sentence or two what you plan before you start, and give a short update when you begin a new part or change the plan.
- Judge what other agents tell you against the plan and the owner's decisions. Don't accept or overrule it blindly.

## How the team works

The main session is the **orchestrator** (the `orchestrator` skill; load it before building work). It briefs four specialists, carries every message between them, merges, and is the only one who talks to the developer. Specialists work on separate branches and open pull requests into `main`:

| Role     | Branch prefix | Owns                                                                                                                                                                            |
| -------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| frontend | `fe/`         | `src/app/[locale]/**` pages, `src/ui/**`, `src/features/*/` components, `src/styles/**`, `src/fonts/**`, `src/i18n/**`, `messages/**`                                           |
| backend  | `be/`         | `src/server/**`, `supabase/**`, `src/lib/env.ts`, `src/app/api/**`, `tools/fake-ggleap/**`, `tools/ggleap-spike/**`, `src/features/*/actions.ts`, `rules.ts`, `availability.ts` |
| qa       | `qa/`         | `tests/**`, test helpers, `vitest.config.ts`, `playwright.config.ts`, `docs/a11y-test-script.md`; reviews every pull request                                                    |
| deploy   | `ops/`        | `.github/**`, `vercel.json`, `next.config.ts`, `docs/RUNBOOK.md`, `.env.example`, `supabase/config.toml`                                                                        |

- The specialists are defined in `.claude/agents/`. Each one automatically gets its own copy of the project under `.claude/worktrees/`, started from `main` on GitHub.
- Stay inside the files your role owns. If you need a change in someone else's files, **tell the orchestrator** exactly what you need. Specialists don't message each other.
- The orchestrator decides shared contracts (types that cross roles, server action signatures) and puts the same text in both briefs; the owner of the file writes them.
- One task = one branch = one pull request, named after the task (e.g. `fe/T-003-tokens`). Small commits, clear messages.
- QA reviews each pull request against the task's "Done when" and the accessibility list, and runs `pnpm check`.
- Never push to `main` directly. Never force-push someone else's branch.
