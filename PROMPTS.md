# Prompts to copy

Replace the parts in [brackets]. Start a new session for each phase or new topic. `/orchestrator` at the start puts the orchestrator in charge; it decides who does what.

## Next phase

> /orchestrator Finish Phase [1] of `docs/BUILD-PLAN.md`. Check first that the previous phase really works on `main`. Done means every task meets its "Done when", `qa` approved every pull request, CI is green, and you walked through the phase's owner checks in section 12 yourself and show me the result of each one. List the checks only I can do, with steps.

## A screen that has to look right

> /orchestrator Build [the booking sheet] so it looks exactly like `docs/design/screens/[phone-ar-14-booking-sheet.png]`. Don't restyle or improve it. Be ambitious: loading, empty, error and offline states, both languages, 320 px to desktop, keyboard and reduced motion. Take screenshots next to the design, list every difference, and fix them. Two rounds at most, then show me.

## A bug

> /orchestrator Fix this bug: [what I did], and [what happened]. I expected [what should happen]. [Screenshot.] Write a failing test that reproduces it, find the cause, fix it, and show me the test passing.

## A change of mind

> /orchestrator Change [this] to [that], because [reason]. Update `docs/OWNER-DECISIONS.md` first, then the code, the tests and both languages. Leave everything else as it is.

## An independent review

> /orchestrator Have `qa` review, without being told how it was built, [the booking code] against `docs/BUILD-PLAN.md` section [5] and `docs/OWNER-DECISIONS.md`. Report only gaps that affect correctness, security or the customer. Skip style.

## An idea that isn't clear yet

> I want [idea] but haven't thought it through. Interview me until you could write the spec, then write it to `docs/specs/[name].md`. Don't build yet.
