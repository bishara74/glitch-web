-- Staff rights need a Google session.
--
-- `private.is_staff()` and `private.is_owner()` ask for two things now: the role, read from `profiles`
-- as before, and a session that began with Google, read from the caller's verified token. Every policy
-- and function that uses them follows. `src/server/db/google-session.ts` is the app's side of the rule.

-- `amr` lists how the session began. Supabase keeps that with the session and writes it into every
-- renewed token. An entry is an object with a `method`, or plain text. `oauth` means Google, because
-- Google is the only OAuth provider we enable: enabling another one means changing this function.
-- `@>` finds nothing in a missing or odd `amr`, and never fails on one.
create function private.is_google_session()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    amr @> '[{"method": "oauth"}]'::jsonb or amr @> '["oauth"]'::jsonb,
    false
  )
  from (select auth.jwt() -> 'amr' as amr) as token;
$$;

-- No grants: only the two checks below call it, with their owner's rights.
revoke execute on function private.is_google_session() from public, anon, authenticated, service_role;

-- Replaced, not dropped, so the grants and the policies stay as they are.
create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_google_session()) and exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('staff', 'owner') and deleted_at is null
  );
$$;

create or replace function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_google_session()) and exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'owner' and deleted_at is null
  );
$$;
