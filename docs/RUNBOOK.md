# Runbook

How to set up, release and repair the GLITCH app. It grows with the build: going live, rotating keys and rolling back are not written yet.

## Fill a new hosted database with its starting data

A hosted Supabase project gets its tables from the migrations, but not the starting data: zones, stations, opening hours and settings. Until you add it, the map is empty.

1. Apply the migrations first.
2. In the Supabase dashboard, open the project and then the SQL Editor.
3. Paste all of `supabase/seed.sql` and run it.
4. Check with `select count(*) from public.stations;`. The answer is 41.

Running it again is safe: rows that already exist are left as they are.

## Sign-in settings of a hosted Supabase project

Go through this list before the site opens, and again after anyone changes a sign-in setting. `supabase/config.toml` doesn't set any of it: that file is only for local stacks.

`<project-ref>` is the project's short code, the first part of its Supabase address. `<our-domain>` is the site's own domain.

**In Google Cloud, under Google Auth Platform**

1. In **Data Access**, allow only these scopes: `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`.
2. In **Audience**, press **Publish app**, so the status is "In production". In "Testing", only people on a list of test users can sign in.
3. In **Clients**, create a client of type **Web application**.
4. Under **Authorized redirect URIs**, add `https://<project-ref>.supabase.co/auth/v1/callback`.
5. Keep the client ID and the client secret for the next part.

**In Supabase, under Authentication, then Sign In / Providers**

1. Leave **Allow new users to sign up** on. With it off, new customers can't sign in with Google.
2. Open **Email**. Turn **Confirm email** on and save. It stays on always, even though the next step turns email sign-in off.
3. Turn the **Email** provider itself off. The app never uses email and password.
4. Open **Google**. Turn it on, and paste the client ID and the client secret.

Why **Confirm email** matters: everyone on `OWNER_EMAILS` becomes an owner when they sign in, and the app trusts Supabase to have confirmed the address. With it off, anyone could register an owner's email, or change their own email to it, and become an owner.

**In Supabase, under Authentication, then URL Configuration**

1. Set **Site URL** to the site's address: `https://<our-domain>`.
2. Under **Redirect URLs**, add `https://<our-domain>/auth/callback**`. Keep the `**`: the page to return to travels in that address, and without it Supabase refuses the address.

**On the host (Vercel), for Production**

1. Set `OWNER_EMAILS` to the owners' Google addresses, separated by commas.
2. Set `NEXT_PUBLIC_SITE_URL` to `https://<our-domain>`. The `https` also makes the browser send the session cookie over https only.
3. Deploy again. New values work only after a new build.

**Last, sign in once on the site with a real Google account.** Our tests use a stand-in for Google, so this is the only check of that part.

## Take the owner role from someone

Do it in this order. Otherwise the person's next sign-in makes them an owner again.

1. On the host, remove their email from `OWNER_EMAILS`.
2. Deploy again.
3. Another owner changes their role. The Staff screen for this comes with T-037.

The database refuses to remove the last owner. Make someone else an owner first.

## The clock

Every 30 seconds the database calls the app at `/api/jobs/tick`, and the app does the work that is due. It does nothing until the two values below are in Supabase's Vault.

**Turn it on**

1. On the host, check that `JOB_SECRET` is set and the app is deployed.
2. In Supabase, open the **Vault** page, under Integrations. Don't use the SQL Editor for this: it can keep the secret in its history.
3. Add a secret named `app_url`. Its value is the site's final production address, with `https://` and no path, such as `https://<our-domain>`.
4. Add a secret named `job_secret`. Its value is exactly the `JOB_SECRET` from the host.
5. Check that it runs, as below.

`app_url` must be the final address, not one that sends visitors on to another (for example from `<our-domain>` to `www.<our-domain>`). The database would follow, but its POST turns into a GET on the way, and the app refuses that.

**Check before the site opens**

Anyone can read the publishable key in the site's code. The Data API must therefore never serve the places where the job secret is kept.

1. In Supabase, open the **Data API** settings.
2. Look at **Exposed schemas**. `vault`, `net`, `cron` and `private` must not be there, now or later.
3. If `graphql_public` is there, take it out. The app doesn't use it.
4. Save.
5. First ask for something that is open, to see that the address and the key are right. Run this in PowerShell, on one line, with your own `<project-ref>` and `<publishable-key>`. The answer must be `200`:

   ```powershell
   curl.exe -s -o NUL -w "%{http_code}" -H "apikey: <publishable-key>" -H "Accept-Profile: public" "https://<project-ref>.supabase.co/rest/v1/stations?limit=1"
   ```

6. Then ask for a closed schema, with the same address and key. The answer must be `406`, which means refused:

   ```powershell
   curl.exe -s -o NUL -w "%{http_code}" -H "apikey: <publishable-key>" -H "Accept-Profile: net" "https://<project-ref>.supabase.co/rest/v1/http_request_queue?limit=1"
   ```

7. Run the second command three more times, with `vault`, `cron` and `private` in place of `net`. Each answer must be `406`.

If step 5 doesn't answer `200`, correct the address or the key before you go on: a `406` proves nothing until then. If step 6 or 7 answers anything but `406`, the schema may be open. Don't open the site, and go back to step 2.

**Is it running?** Run this in the SQL Editor:

```sql
select last_ok_at, now() - last_ok_at < interval '90 seconds' as moving, last_error
from public.gg_sync_state where job = 'clock';
```

`moving` must be `true`. No row at all means it has never run.

**If it isn't,** look at the last answers from the app:

```sql
select created, status_code, timed_out, error_msg
from net._http_response order by created desc limit 5;
```

| What you see | What it means |
|---|---|
| 401 | `job_secret` in Vault and `JOB_SECRET` on the host are different |
| 405 | `app_url` sends visitors on to another address |
| 503 | The app can't reach the database |
| No status code | The app was not reached. Read `error_msg` |
| No new rows | One of the three causes below |

When there are no new rows, check these in order:

1. A value is missing. Both `app_url` and `job_secret` must be in Vault.
2. A run failed. Read `return_message`:

   ```sql
   select start_time, status, return_message
   from cron.job_run_details order by start_time desc limit 5;
   ```

3. The part of the database that sends the calls (pg_net) stopped. Count the calls that wait:

   ```sql
   select count(*) from net.http_request_queue where url like '%/api/jobs/tick';
   ```

   If it stays at 1 for more than a minute, start pg_net again:

   ```sql
   select net.worker_restart();
   ```

**Change the secret**

1. Change `JOB_SECRET` on the host.
2. Deploy again.
3. Change `job_secret` in Vault to the same value.

Between steps 2 and 3 the app answers 401 and the clock stands still. No work is done twice.

**Pause it:** delete `app_url` from Vault. Add it again to go on.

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
