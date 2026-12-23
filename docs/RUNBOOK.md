# Runbook

How to set up, release and repair the GLITCH app. It grows with the build: going live, rotating keys and rolling back are not written yet.

## Fill a new hosted database with its starting data

A hosted Supabase project gets its tables from the migrations, but not the starting data: zones, stations, opening hours and settings. Until you add it, the map is empty.

1. Apply the migrations first.
2. In the Supabase dashboard, open the project and then the SQL Editor.
3. Paste all of `supabase/seed.sql` and run it.
4. Check with `select count(*) from public.stations;`. The answer is 41.

Running it again is safe: rows that already exist are left as they are.

## Merge only when the checks are green

GitHub can't enforce this for us. Blocking a merge on a failed check in a private repository needs a paid plan, so the merge button works even when a check is red.

GitHub also runs no checks on a pull request that conflicts with `main`, so an old green result can stay visible. First run `gh pr view <number> --json mergeable`. If it says `CONFLICTING`, merge `main` into the branch and wait for new checks.

Then run `gh pr checks <number>`. Every line must say `pass`. `Database tests` may say `skipping`, but only while `supabase/migrations` has no `.sql` file. It also skips when `Secret scan` fails, and that is not green.

## Never promote a preview to production

Production is built from `main`, after review and green checks. Don't put a preview live in either of these ways:

- **"Promote to Production" on a preview.** Vercel builds that branch again with the production settings, so code that was never merged goes live.
- **Pointing the live address at a preview** with `vercel alias`. Nothing is built again. The `/dev` pages, which show our design parts, are switched on or off when the app is built, so they would become public. The site would also run on the preview's settings.

## CI says "toomanyrequests" or "Rate exceeded"

The database job downloads Supabase's images from a public registry that limits how often it can be asked. The Supabase CLI waits, tries again, and then tries two other registries, so the message alone is harmless when the job passes.

If the job fails because of it:

1. Wait about ten minutes.
2. Run only the failed jobs again: `gh run rerun <run id> --failed`.
3. If it keeps failing, look at https://status.supabase.com and https://www.githubstatus.com.

Do not set `SUPABASE_INTERNAL_IMAGE_REGISTRY`. It ties the CLI to one registry and turns the other two off.

## The secret scan is red

Its log names the file, the line and the rule, with the secret hidden.

- **A real key or password:** replace it with a new one at the service it belongs to, straight away. Deleting the line is not enough, because the old commit still holds it. Then take the commit out of the branch.
- **A made-up value in a test:** make it look less like a real one. If that isn't possible, add a narrow exception to `.gitleaks.toml` and point it out in the pull request.
