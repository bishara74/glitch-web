# GLITCH · booking web app

Seat booking for GLITCH, Bethlehem. Next.js + Supabase, backed by ggLeap.

- Rules for contributors and AI sessions: `CLAUDE.md`
- First session: `START-HERE.md`. Ready-made prompts: `PROMPTS.md`
- Plan: `docs/BUILD-PLAN.md`, overridden by `docs/OWNER-DECISIONS.md`
- Design source: `docs/design/`

```bash
pnpm install
cp .env.example .env.local   # fill in
pnpm dev
pnpm check                   # lint, types, format, unit tests
```

## Compare a screen with the design

```bash
pnpm design:compare                 # every screen in the list
pnpm design:compare -g phone-en     # only names that contain this
```

It builds the app, opens each screen in `tests/design/screens.ts` at the size, language and state of its picture in `docs/design/screens/`, and prints what it compared (the whole picture or only a part), how many pixels differ and where (x, y, w, h in CSS pixels from the picture's top left corner). It never fails because of a difference: you look and decide. A small number can be a real mistake: one wrong digit is about 20 to 100 pixels. At the end it lists the pictures that have no entry yet, and those compared only in part.

`design-compare/` (not in git) then holds, for each picture:

- `phone-en-08-pc-vip-lit.png`: our screen, named like the design's picture.
- `phone-en-08-pc-vip-lit.compare.png`: design left, app right, then the differences in pink, with a frame round each group.

To add a screen, add an entry to `tests/design/screens.ts`. One entry covers both languages:

- `picture`: the file name with `*` for the language. `phone` is 390 × 844, `desktop` 1440 × 900, both at 2x.
- `path`: the address after the language. A dev page with the design's sample data needs no database. The browser's clock stands at Thursday 19 November 2026; a page that reads the time on the server needs the same day, `designNow`.
- `steps`: the clicks that lead to the state.
- `crop`: compare only this part of the picture. With `element`, the part starts at that element's corner on our page, so a piece can be compared before the page around it exists. Its position on the page is then not checked.

Edges that lie up to half a pixel off or are smoothed differently pass, and so do colours up to 3 of 255 steps apart. Text can still show thin leftovers, because fonts are drawn a little differently on each system. Endless animations are shown at their first frame, so the pulsing dot of an occupied room can differ from the picture.
