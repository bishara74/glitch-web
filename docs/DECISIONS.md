# Decisions made while building

One or two lines each, newest last.

- 2026-12-22 · Stack pinned at T-001: Next.js 16.5.3, React 19.3.1, Tailwind 4.3, TypeScript (strict), Vitest 5.1, Playwright 1.66, Zod 4.6, pnpm 10.28, Node 22.
- 2026-12-22 · Skills for the team are text-only copies in `.claude/skills/` (see its SOURCES.md); no third-party scripts or hooks are installed.
- 2026-12-22 · The build moved to Claude Code on the developer's computer, run by an orchestrator session with four specialist subagents (agent teams do not run in the desktop app). Spike output is committed sanitised under `fixtures/ggleap/`; raw output stays out of git.
- 2026-12-23 · T-003 · Font files come from the `@fontsource` packages 5.3.1 (OFL), cut down by `src/fonts/subset.py` (hinting dropped). Arabic and Latin are joined in one file per weight, so digits and ₪ inside Arabic text match the canvas. Missing characters: add them in the script and rebuild.
- 2026-12-23 · T-003 · next/font can't preload per language, so its own preload is off and the layout preloads `firstPaintFonts`. Font file names must hold no hyphen, or each preloaded font downloads twice (an e2e test guards this).
- 2026-12-23 · T-003 · Text sizes are rem, spacing is px (`p-4` = 16px = `space-4`), so 200% text on a 320px phone keeps its room.
- 2026-12-23 · T-003 · The cut goes on through `cut()` only. On focus the clip opens a 2px amber band that follows the cut; boxes around an `<input>` use `ring: "within"`.
- 2026-12-23 · T-003 · Dev pages are a 404 when the build has `VERCEL_ENV=production`, decided at build time. A check per request would answer 200, because Cache Components sends the page shell first.
- 2026-12-23 · T-003 · Wording on `/dev` pages lives beside the page, not in `messages/`: customers never see it.
