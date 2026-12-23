# How to brief GPT-6 agents

An agent sees `AGENTS.md` and your brief, not this chat. Brief it the way you would ask a colleague who knows the project.

```text
Task: <ID and name>. Work in: <folder>. Branch: cx/<ID>-<short name>.
Outcome: <what works when this is done>
Why: <who uses it and what matters to them>
Look at: <exact files and plan sections, nothing more>
Contracts: <types or signatures agreed elsewhere, word for word>
Done when: <what I will check: commands, pictures, behaviour>
Be thorough about: <the one part that must not be wrong>
Leave alone: <files and topics out of scope>
Return: result, evidence, open questions. Under 200 words.
```

- **Define the end.** These models tend to stop after a first version. Say what finished means, and that running it and fixing what fails belongs to the task.
- **Give the outcome, not the recipe.** Name steps only when the order matters.
- **Say where thoroughness counts.** "Be exhaustive about the lock" beats "be careful".
- **Few firm rules.** Use "never" and "ask first" only for real limits, or the agent stops where it could go on.
- **Point to a document by need**: "`docs/OWNER-DECISIONS.md` for prices and cancelling", not "read all the docs".
- **For a screen**, name its pictures in `docs/design/screens/` and the size it is seen at (390 x 844 or 1440 x 900). Ask for a comparison at that size, in both languages, and for trying every button. Say "match exactly, don't restyle".
- **For a review**, give the pull request, the task and the plan section. Leave out why the author thinks it is right.
- **Effort:** medium for a clear task, high to follow one cause through several parts, extra high only when several causes mix. Astra is for the hard part, not the whole task.

Sources, read on 23 Dec 2026: OpenAI's "Prompting GPT-6.2 in Codex" and "Rethinking skills and prompts for GPT-6 Astra". The brief format is ours.
