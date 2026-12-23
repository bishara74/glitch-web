# Database tests

Name a test `*.db.test.ts` and start it with `// @vitest-environment node`. It runs in two places:

| Command        | Database                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------ |
| `pnpm check`   | PGlite: Postgres 17 inside the test process. No Docker.                                    |
| `pnpm test:db` | A real local Supabase stack, through `SUPABASE_DB_URL`. CI runs it. Only on this computer. |

```ts
const db = setUpTestDatabase(); // once per file, at the top

const lina = await db.createPerson("customer"); // also "staff" or "owner"
await db.as(lina, "select * from public.profiles"); // or "anonymous", or "server"
await db.admin("update public.zones set floor = 1"); // past every access rule
```

- Each test runs in one transaction that is rolled back, so `now()` stands still inside it.
- A refused statement throws an error with Postgres's `code` (42501 is "permission denied") and
  leaves the test usable. A row hidden by a policy is no error: the `count` is 0.
- PGlite and `pg` return some types differently. Cast in the SQL: `::int`, `::text`.
- PGlite applies `supabase-stand-in.sql`, every migration, then the seed. A migration that needs an
  extension or another part of Supabase needs it added in `drivers.ts` or in the stand-in.
- pg_cron, pg_net and Vault are tables and functions in the stand-in: tests see what a migration
  scheduled and what it would send. The real clock runs in CI (`tests/e2e/tick.spec.ts`).
- If something can't run in PGlite, use `describe.skipIf(!onRealStack)` and write the reason beside it.
