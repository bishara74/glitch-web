# How to brief an Opus 5.6 specialist

A specialist starts with an empty head: it sees `CLAUDE.md`, its role file and your brief, not your conversation. Write the brief so that it needs nothing else.

## The shape of a brief

```text
Task: T-0xx, <name>. Branch: <prefix>/T-0xx-<short-name>.
Outcome: <what exists and works when this is done, in one or two sentences>
Why: <who uses it and what matters to them>
Look at: <exact files and plan sections>
Contracts: <types, signatures or message keys agreed with other roles, word for word>
Skills: <one to three>
Done when: <the plan's "Done when", plus the commands or screenshots that prove it>
Limits: <what not to touch, what is out of scope>
Return: branch and pull request, evidence, decisions you made, open questions.
```

## What works with Opus 5.6

- **Give the outcome, not the steps.** It plans well by itself. Add a step only when the order matters.
- **Say why.** "Customers book on phones with weak internet" leads to better choices than "make it fast".
- **Make success checkable.** A command that passes, a screenshot beside the design, a number. Ask for the output, not for "all tests pass".
- **Point to files.** Exact paths and plan sections beat descriptions.
- **Tell it only what it can't find in the repo.** Don't repeat `CLAUDE.md`.
- **For a screen that has a picture in `docs/design/screens/`, say "match these pictures exactly" and name them.** Don't add "make visuals look better": it invites changes. Keep that sentence for screens without a picture, such as the admin. Also name the states you want: loading, empty, error, offline, both languages, 320 px to desktop.
- **Plain words.** No capitals for emphasis, no "think step by step", no request to write out its reasoning.
- **Independent review.** Give `qa` the task, the plan section and the branch. Leave out the author's explanation of why it is right. Ask for gaps in correctness, security, accessibility and the design, not style.
- **State approvals as rules.** "Never call the real ggLeap API" is clear; "be careful with ggLeap" is not.
- **Slow commands.** Ask for independent slow checks to run at the same time.
- **Two failed corrections mean a bad brief.** Start a fresh specialist with a better brief instead of correcting a third time.

## Example

```text
Task: T-004, both languages. Branch: fe/T-004-languages.
Outcome: /ar and /en open with the right language and direction, and the language switch keeps the page and its filters.
Why: most customers read Arabic; some read English. A switch that loses their picked seats loses the booking.
Look at: docs/BUILD-PLAN.md section 13 (T-004), docs/design/Main-phone.dc.html for the Arabic wording, src/app/.
Contracts: message files are messages/ar.json and messages/en.json with equal keys.
Skills: react-best-practices.
Done when: the plan's "Done when" holds; unit tests for dates, digits and plurals pass; an e2e test covers the switch; pnpm check and pnpm build pass. Show the output and one screenshot per language.
Limits: no new screens. Tokens and fonts belong to T-003.
Return: branch and pull request, evidence, decisions you made, open questions.
```

Sources: [Prompting Claude Opus 5.6](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6) and [Claude Code best practices](https://code.claude.com/docs/en/best-practices.md), read on 22 Dec 2026. The brief format and the example are ours.
