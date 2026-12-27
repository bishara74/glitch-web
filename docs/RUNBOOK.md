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

Keep this order. It makes sure that nobody can sign up before addresses are confirmed.

1. On the main form, turn **Confirm email** on. Turn **Allow anonymous sign-ins** and **Allow manual linking** off. Before the site first opens: if **Email** or **Phone** is on in the provider list, turn it off for now. The parts below say when to turn each one on.
2. Press **Save changes**.
3. Turn **Allow new users to sign up** on so new customers can use Google or receive an email code. Save changes.
4. Open **Google**, turn **Enable Sign in with Google** on, and enter the Google client ID and secret. Save.

Keep **Confirm email** on. The Google callback uses the confirmed address to identify owners on `OWNER_EMAILS`.

Keep **Secure email change** on. Keep **Allow manual linking** off: staff rights depend on it.

**Email codes**

1. Configure custom SMTP with a verified sending domain. Supabase's default SMTP service sends only to project team addresses. Use the provider dashboard or the deployment secret store for credentials. [Supabase custom SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp)
2. Confirm that migration `0011_staff_google_only.sql` is applied before you enable email codes.
3. In **Sign In / Providers**, enable **Email** and set OTP length to six digits and expiry to at most 600 seconds. Keep **Confirm email** on. In **Email Templates**, put `{{ .Token }}` in the **Magic link or OTP** and **Confirm sign up** templates so returning and new customers both receive a code. Remove sign-in links from both templates. [Supabase passwordless email setup](https://supabase.com/docs/guides/auth/auth-email-passwordless)
4. In a staging environment, verify that the same confirmed address returns one account in either Google/email order, and that a password set before address confirmation cannot sign in after confirmed ownership is established. [Supabase identity linking](https://supabase.com/docs/guides/auth/identities)
5. On staging, sign in to a test owner account with its own Google account. To make one, put its address in staging's `OWNER_EMAILS`, deploy again and sign in once. The same rule covers staff and owners. Check that the staff pages open, and still open after more than an hour. Sign in to the same account with an email code and check that no staff page or staff data opens. Keep Google the only OAuth provider, and keep **Allow manual linking** off: staff rights depend on both.

**WhatsApp codes**

1. Keep `WHATSAPP_OTP_ENABLED=0` on the host while setting up Twilio. The site hides the WhatsApp option and refuses both WhatsApp actions with that setting.
2. Configure a Twilio Verify Service with an approved WhatsApp sender and template. Set codes to six digits and leave SMS fallback off. [Twilio Verify WhatsApp setup](https://www.twilio.com/docs/verify/whatsapp)
3. In Supabase **Sign In / Providers**, open **Phone**, turn **Confirm phone** on and select **Twilio Verify**. Enter the Twilio credentials and Verify Service SID in the dashboard. Keep Phone disabled while you prepare the abuse controls below. [Supabase phone sign-in setup](https://supabase.com/docs/guides/auth/phone-login)
4. After the provider setup and abuse checks pass, enable **Phone** in Supabase, set the server variable `WHATSAPP_OTP_ENABLED=1` for the intended deployment and redeploy. To withdraw the option, set the host variable back to `0`, redeploy and disable the Supabase Phone provider.

**Limits and verification**

- Configure the Supabase and Twilio Verify rate limits for expected traffic. Set Supabase’s email minimum resend interval to 50 seconds and the phone interval to 200 seconds. The sheet waits 60 seconds for email and 200 seconds for WhatsApp. The email margin helps the next request reach the provider after the cooldown, since the sheet gives the same response for accepted and refused sends. The app also limits sends per recipient, visitor network and site. Verification has separate budgets per issued code, recipient and visitor together, recipient, visitor network and site. [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)
- Create a Cloudflare Turnstile widget for the site domain. Add the site key and secret to the host as `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`. In Supabase **Authentication → Bot and Abuse Protection**, enable CAPTCHA, select Turnstile and enter the widget secret. Verify a fresh challenge precedes each delivery request, including resends. [Supabase CAPTCHA integration](https://supabase.com/docs/guides/auth/auth-captcha)
- In Supabase **Authentication → Rate Limits**, enable IP address forwarding. Set `SUPABASE_SECRET_KEY` to a current `sb_secret_` key in the deployment secret store. The app forwards the single visitor address from Vercel ingress in the server-only `Sb-Forwarded-For` header. Verify that Vercel provides that address in `x-vercel-forwarded-for`. [Supabase IP forwarding](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding)
- For local browser tests, use the message-free stand-in with `SIGN_IN_STAND_IN=1`. Add `SIGN_IN_STAND_IN_WHATSAPP=1` to show WhatsApp.

**In Supabase, under Authentication, then URL Configuration**

1. Set **Site URL** to the site's address: `https://<our-domain>`.
2. Under **Redirect URLs**, add `https://<our-domain>/auth/callback**`. Keep the `**`: the page to return to travels in that address, and without it Supabase refuses the address.

**Before you set `OWNER_EMAILS`: look for false accounts**

Do this if **Confirm email** was ever off in this project, even for a moment, or if you aren't sure. An account made in that time stays marked as confirmed. The owner's first Google sign-in would join that account and make it an owner, and the stranger who made it could still get in.

1. In Supabase, open **Authentication**, then **Users**.
2. Search for the address of each owner.
3. Delete every account with that address, even if it shows only Google: a stranger's account can look the same. The owner simply signs in again.

If the site is already open, ask for help before you delete: the account may hold real data.

**On the host (Vercel)**

1. For Production, set `OWNER_EMAILS` to the owners' Google addresses, separated by commas.
2. For Production, set `NEXT_PUBLIC_SITE_URL` to `https://<our-domain>`. The `https` also makes the browser send the session cookie over https only.
3. All required values in `.env.example` must be set first. For `JOB_SECRET`, see "Make the secret".
4. Deploy again. New values work only after a new build.
5. In the project's settings, open **Deployment Protection**. Keep **Vercel Authentication** on, with **Standard Protection**. Every old deployment keeps its own address and its old `OWNER_EMAILS`. This setting closes those addresses to strangers.

**Last, sign in once on the site with a real Google account.** Our tests use a stand-in for Google, so this is the only check of that part.

## Give someone the staff or owner role

**Before you give someone the staff or owner role:** the account must have an email address, and the person must have signed in once with their own Google account at that same address. In Supabase, under **Authentication**, then **Users**, check that the account shows Google. If a staff member loses access, check their Google identities: each one must have the account's address. One with another address removes staff rights until it is deleted. Find out how it got there before you delete it.

## Take the owner role from someone

Do it in this order. Otherwise the person's next sign-in makes them an owner again.

1. On the host, remove their email from `OWNER_EMAILS`.
2. Deploy again.
3. Check that **Deployment Protection** is on, as described above. Old deployments still have the old list, and a sign-in through one of them would make the person an owner again.
4. Another owner changes their role.

**Step 4 has no screen yet.** The Staff screen comes with T-037. If you need it before then, ask for help. Don't change the role in the database yourself: that skips the check that keeps at least one owner.

The database refuses to remove the last owner. Make someone else an owner first.

## The clock

Every 30 seconds the database calls the app at `/api/jobs/tick`, and the app does the work that is due. It does nothing until the two values below are in Supabase's Vault.

**Check before the site opens**

Anyone can read the publishable key in the site's code. The Data API must therefore never serve the places where the job secret is kept.

1. In Supabase, open the **Data API** settings.
2. Look at **Exposed schemas**. `vault`, `net`, `cron` and `private` must not be there, now or later.
3. If `graphql_public` is there, take it out. The app doesn't use it.
4. Save.
5. First ask for something that is open, to see that the address and the key are right. Run this in PowerShell, on one line, with your own `<project-ref>` and `<publishable-key>`. The answer must be `200`:

   ```powershell
   curl.exe -s -o NUL -w "%{http_code}\n" -H "apikey: <publishable-key>" -H "Accept-Profile: public" "https://<project-ref>.supabase.co/rest/v1/stations?limit=1"
   ```

6. Then ask for a closed schema, with the same address and key. The answer must be `406`, which means refused:

   ```powershell
   curl.exe -s -o NUL -w "%{http_code}\n" -H "apikey: <publishable-key>" -H "Accept-Profile: net" "https://<project-ref>.supabase.co/rest/v1/http_request_queue?limit=1"
   ```

7. Run the second command four more times, with `vault`, `cron`, `private` and `graphql_public` in place of `net`. Each answer must be `406`.

If step 5 doesn't answer `200`, correct the address or the key before you go on: a `406` proves nothing until then. If step 6 or 7 answers anything but `406`, the schema may be open. Don't open the site, and go back to step 2.

**Make the secret**

`JOB_SECRET` on the host and `job_secret` in Vault must be the same text, at least 32 random characters. The host may not show it to you again after you save it. So make one, and put it in both places before you do anything else.

This PowerShell command makes one and copies it. It shows nothing, and the secret doesn't end up in PowerShell's history:

```powershell
& { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) } | Set-Clipboard
```

Don't copy anything else until the secret is in both places. Afterwards, copy some other text, so the secret leaves the clipboard. If Windows keeps a clipboard history (Windows key + V), delete it there too.

**Turn it on**

1. Make a secret with the command above.
2. On the host, set `JOB_SECRET` for Production: paste and save.
3. In Supabase, open **Integrations**, then **Vault**. Don't use the SQL Editor for this: it can keep the secret in its history.
4. Add a secret named `job_secret`: paste the same text and save.
5. On the host, deploy again.
6. In Vault, add a secret named `app_url`. Its value is the site's final production address, with `https://` and no path, such as `https://<our-domain>`.
7. Check that it runs, as below.

`app_url` must be the final address, not one that sends visitors on to another (for example from `<our-domain>` to `www.<our-domain>`). The call would not arrive as it should, and the app would refuse it with 401 or 405:

- With a redirect of type 307 or 308, the secret is dropped on the way to the other address, so the answer is 401.
- With type 301 or 302, the POST turns into a GET, so the answer is 405.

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
| 401 | `job_secret` in Vault and `JOB_SECRET` on the host are different, or `app_url` sends visitors on to another address |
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

1. Make a new secret with the command under "Make the secret".
2. On the host, change `JOB_SECRET`: paste and save.
3. Deploy again, and wait until it is live. Don't copy anything else meanwhile.
4. In Vault, change `job_secret`: paste the same text and save.
5. Copy some other text, so the secret leaves the clipboard.

Between steps 3 and 4 the app answers 401 and the clock stands still. No work is done twice.

If you lose the secret on the way, start again with a new one. Nothing breaks: the clock only waits.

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
