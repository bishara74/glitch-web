# Who does what

Two teams, one repository. The Claude Code orchestrator leads, merges and keeps this page up to date. Whether a task is running or done is on GitHub, not here. The goal is the same quality for fewer tokens: every task goes to the cheapest model that does it well, and nothing is done twice.

## Now: finish Phase 1 with the Version 3 design

| Order | Task | Team | Agent and model |
|---|---|---|---|
| 1 | Confirm on #20 and #21 that Codex's six points are settled. One short comment on each | Codex | `reviewer` |
| 2 | Merge #20, then #21, then #19 | Claude | orchestrator; `qa` only for what changed since its last look |
| 3 | **T-015, on the open pull request #23:** draw Version 3 of the map, with R1 | Claude | `frontend` on **Opus**: the drawing has to be exact |
| 3 | **T-073 Racing data and half-hour rules.** Starts when #21 is merged | Codex | `builder` |
| 4 | T-016, T-017, T-018: camera and filters, light effects, accessibility of the map | Claude | `frontend` on Sonnet |
| 4 | T-022: link stations to ggLeap devices, first health screen | Codex | `builder` |
| 5 | T-019, T-020 and the browser half of T-021: the booking page on phone and desktop | Claude | `frontend` on Sonnet |
| 6 | Independent review of the booking page | Codex | `reviewer` |

## Next: Phase 2

| Task | Team | Agent and model |
|---|---|---|
| T-023, the lock against double bookings | Claude | `backend` on **Opus** |
| Try to break T-023 | Codex | `expert` |
| Everything else in Phase 2 | decided when Phase 1 is done | Sonnet or `builder` unless it is about money, sign-in or the lock |

## T-073, the contract

Names are fixed in `docs/OWNER-DECISIONS.md`, "Racing seat".

- A migration with the next free number adds `race` to `device_kind` and the racing rules to `settings` and `settings_public`: shortest 30, longest 180, step 30. The seed gets the zone and the station. The fake ggLeap gets one more console for R1.
- `src/features/booking/rules.ts` exports `rulesFor(rules, device): BookingRules`: the rules with the racing values put in for `race`, unchanged for the others. `slots.ts` needs no second path.
- The price table in `src/server/map/prices.ts` gets a unit, so that 10 ₪ for 30 minutes per seat can't be read as 10 ₪ an hour per person.
- The map draws R1 only when T-015 is merged. Until then `geometry.db.test.ts` leaves out the `race` rows. Whichever of the two merges second takes that exception out and makes both sides equal.
- Done when: `pnpm check`, `pnpm build` and the database tests pass, and tests show that racing offers 18:00, 18:30, 19:00 and lengths of 30 to 180 minutes, while a PC still has whole hours.

## So that the teams don't collide

- Only one open pull request at a time may add a migration. Look at the open ones first.
- `messages/*.json` and `docs/DECISIONS.md`: add lines, don't reorder.
- A finished pull request is reviewed once by the other team if this page says so, and by nobody twice.

## Spend little

- **Start a new chat for each phase or big task.** A long chat sends its whole history again and again.
- **Look at the pictures you need, not at all of them.** `docs/design/README.md` lists what changed in Version 3, so open those pictures and leave the rest.
- Search `docs/BUILD-PLAN.md` for the task ID. Don't read it whole; it is about 30,000 tokens.
- Brief an agent only when the job is bigger than the briefing. A fix of a few lines goes back to the agent that wrote the code.
- Two agents at once at most. Each starts by reading the project again.
- Run only the tests of the files that changed; everything once, before the pull request.
- Reports under 200 words, with the failing part of an output and not all of it.
- Two failed tries on a cheaper model: give it to the stronger one with what was learned, instead of a third try.
