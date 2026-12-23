-- T-010 · What every copy of our server shares when it talks to ggLeap: one token, one count of
-- calls, and the counters that slow down abuse.
--
-- The tables sit in `private`, which the Data API does not expose. The server uses the functions
-- below, which only `service_role` may run. They take an optional time, `p_at`, for tests; the
-- server leaves it out and the database's own clock decides, so servers never have to agree on one.

-- ---------------------------------------------------------------------------
-- The ggLeap token
-- ---------------------------------------------------------------------------
create table private.gg_auth (
  id             smallint primary key default 1 check (id = 1),
  jwt            text,
  -- When the sign-in began, so the token is never older than we think.
  fetched_at     timestamptz,
  -- Whoever renews the token holds the lease. No database lock is held during the HTTP call.
  lease_id       uuid,
  lease_started  timestamptz,
  lease_until    timestamptz,
  -- Why the last sign-in failed. Until `lease_until` it is the answer for everyone else.
  failure        text,
  constraint a_token_has_an_age check ((jwt is null) = (fetched_at is null))
);
insert into private.gg_auth default values;
alter table private.gg_auth enable row level security;

-- `use`: here is a token. `renew`: the caller renews it now, and `jwt` is the old one if it still
-- works. `wait`: someone else is renewing and there is nothing to use yet, so ask again shortly.
-- `failed`: a sign-in has just failed, for the reason in `failure`, and may be tried at `retry_at`.
-- `p_rejected` is a token ggLeap answered 401 to; it is thrown away if it is still the stored one.
create function public.gg_acquire_token(
  p_lease uuid,
  p_rejected text default null,
  p_at timestamptz default null
)
returns table (verdict text, jwt text, failure text, retry_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  auth private.gg_auth;
  now_at timestamptz;
begin
  select * into strict auth from private.gg_auth where id = 1 for update;
  -- Read after the lock: waiting for it takes time.
  now_at := coalesce(p_at, clock_timestamp());

  if auth.jwt = p_rejected then
    update private.gg_auth a set jwt = null, fetched_at = null where a.id = 1;
    auth.jwt := null;
  end if;
  -- ggLeap ends it at 10 minutes. The last half minute is left out: a call may take a while.
  if now_at >= auth.fetched_at + interval '9 minutes 30 seconds' then
    auth.jwt := null;
  end if;

  if auth.jwt is not null
     and (now_at < auth.fetched_at + interval '5 minutes' or auth.lease_until > now_at) then
    return query select 'use'::text, auth.jwt, null::text, null::timestamptz;
  elsif auth.lease_until > now_at then
    return query select case when auth.lease_id is null then 'failed' else 'wait' end, null::text,
      auth.failure,
      -- After a 429 the pause of the limiter is the longer wait.
      greatest(auth.lease_until, (select l.paused_until from private.gg_limiter l where l.id = 1));
  else
    -- Longer than a sign-in may take (8 seconds), and short enough if its holder dies.
    update private.gg_auth a
    set lease_id = p_lease, lease_started = now_at, failure = null,
        lease_until = now_at + interval '15 seconds'
    where a.id = 1;
    return query select 'renew'::text, auth.jwt, null::text, null::timestamptz;
  end if;
end;
$$;

-- False when the lease has gone to someone else, whose token then stays.
create function public.gg_save_token(p_lease uuid, p_jwt text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.gg_auth
  set jwt = p_jwt, fetched_at = lease_started, failure = null,
      lease_id = null, lease_started = null, lease_until = null
  where id = 1 and lease_id = p_lease;
  return found;
end;
$$;

-- After a failed sign-in. Nobody signs in for 5 seconds, so a broken sign-in does not eat the calls.
-- Without a reason nothing was sent, and the next caller may sign in at once.
create function public.gg_release_token(
  p_lease uuid,
  p_failure text default null,
  p_at timestamptz default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.gg_auth
  set lease_id = null, lease_started = null, failure = p_failure,
      lease_until = case when p_failure is not null
        then coalesce(p_at, clock_timestamp()) + interval '5 seconds' end
  where id = 1 and lease_id = p_lease;
$$;

-- ---------------------------------------------------------------------------
-- The call limiter
-- ---------------------------------------------------------------------------
create table private.gg_limiter (
  id            smallint primary key default 1 check (id = 1),
  -- In UTC, as ggLeap counts.
  day           date not null default '2000-01-01',
  calls_today   integer not null default 0 check (calls_today >= 0),
  -- Set after ggLeap answered 429.
  paused_until  timestamptz,
  pause_reason  text check (pause_reason in ('rate_limited', 'quota_exhausted'))
);
insert into private.gg_limiter default values;
alter table private.gg_limiter enable row level security;

-- The calls of the last half hour.
create table private.gg_calls (
  id         bigint generated always as identity primary key,
  called_at  timestamptz not null,
  endpoint   text not null,
  priority   text not null check (priority in ('interactive', 'background'))
);
create index gg_calls_called_at_idx on private.gg_calls (called_at);
alter table private.gg_calls enable row level security;

-- Counts one call and answers `ok`, or refuses it: `rate_limited` or `quota_exhausted`, with the
-- time from which it is worth asking again. A counted call stays counted whatever ggLeap answers.
create function public.gg_take_call(
  p_endpoint text,
  p_priority text,
  p_at timestamptz default null
)
returns table (verdict text, retry_at timestamptz, calls_today integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- ggLeap allows 20 calls in any 60 seconds. Two seconds more, because a call reaches ggLeap
  -- a little after we count it, and not always equally late.
  minute constant interval := interval '62 seconds';
  sign_in constant text := 'authorization/public-api/auth';
  limiter private.gg_limiter;
  now_at timestamptz;
  midnight timestamptz;
  spacing interval;
  last_call timestamptz;
  used record;
begin
  -- One caller at a time, so two servers can never both take the last call.
  select * into strict limiter from private.gg_limiter l where l.id = 1 for update;
  now_at := coalesce(p_at, clock_timestamp());
  midnight := (date_trunc('day', now_at at time zone 'UTC') + interval '1 day') at time zone 'UTC';
  if limiter.day <> (now_at at time zone 'UTC')::date then
    limiter.day := (now_at at time zone 'UTC')::date;
    limiter.calls_today := 0;
    update private.gg_limiter l set day = limiter.day, calls_today = 0 where l.id = 1;
  end if;
  delete from private.gg_calls c where c.called_at < now_at - interval '35 minutes';

  if limiter.paused_until > now_at then
    return query select limiter.pause_reason, limiter.paused_until, limiter.calls_today;
    return;
  end if;
  if limiter.calls_today >= 10000 then
    return query select 'quota_exhausted'::text, midnight, limiter.calls_today;
    return;
  end if;

  -- The day runs low: background work slows down at 8,500 calls and all but stops at 9,500, so
  -- people can still book. Each wait is a little short of the plan's, for a tick that comes early.
  if p_priority = 'background' and p_endpoint <> sign_in then
    if limiter.calls_today >= 9500 then
      if p_endpoint <> 'bookings/get-bookings' then
        return query select 'quota_exhausted'::text, midnight, limiter.calls_today;
        return;
      end if;
      spacing := interval '4 minutes 50 seconds';
    elsif limiter.calls_today >= 8500 then
      spacing := case p_endpoint
        when 'machines/get-all' then interval '55 seconds'
        when 'consoles/get-all' then interval '55 seconds'
        when 'coins/all-balances' then interval '29 minutes'
      end;
    end if;
    if spacing is not null then
      select max(c.called_at) into last_call from private.gg_calls c
      where c.endpoint = p_endpoint and c.priority = 'background';
      if last_call > now_at - spacing then
        return query select 'rate_limited'::text, last_call + spacing, limiter.calls_today;
        return;
      end if;
    end if;
  end if;

  select count(*) as total,
         count(*) filter (where c.priority = 'background') as background,
         count(*) filter (where c.endpoint = sign_in) as sign_ins,
         min(c.called_at) as first_call,
         min(c.called_at) filter (where c.priority = 'background') as first_background,
         min(c.called_at) filter (where c.endpoint = sign_in) as first_sign_in
  into used
  from private.gg_calls c where c.called_at > now_at - minute;

  -- When the last of the limits it hits has room again; empty when it hits none.
  retry_at := greatest(
    case when used.total >= 20 then used.first_call end,
    case when p_priority = 'background' and used.background >= 10 then used.first_background end,
    case when p_endpoint = sign_in and used.sign_ins >= 5 then used.first_sign_in end
  ) + minute;
  if retry_at is not null then
    return query select 'rate_limited'::text, retry_at, limiter.calls_today;
    return;
  end if;

  insert into private.gg_calls (called_at, endpoint, priority)
  values (now_at, p_endpoint, p_priority);
  update private.gg_limiter l set calls_today = l.calls_today + 1 where l.id = 1;
  return query select 'ok'::text, null::timestamptz, limiter.calls_today + 1;
end;
$$;

-- After a 429. Nobody calls until the pause is over, because refused calls may count too. For the
-- daily quota it is 10 minutes and not until midnight: how ggLeap words that refusal is a guess
-- until spike S2, and a wrong guess must not close bookings for the day.
create function public.gg_pause(p_reason text, p_at timestamptz default null)
returns timestamptz
language sql
security definer
set search_path = ''
as $$
  update private.gg_limiter
  set pause_reason = p_reason,
      paused_until = greatest(
        paused_until,
        coalesce(p_at, clock_timestamp())
          + case p_reason when 'quota_exhausted' then interval '10 minutes' else interval '62 seconds' end
      )
  where id = 1
  returning paused_until;
$$;

-- ---------------------------------------------------------------------------
-- Limits on what one person or one address may do (section 10 of the plan)
-- ---------------------------------------------------------------------------
create table private.rate_limits (
  key         text primary key check (key <> ''),
  -- The accepted hits of the running window. Limits are small, so the list is too.
  hits        timestamptz[] not null,
  expires_at  timestamptz not null
);
create index rate_limits_expires_at_idx on private.rate_limits (expires_at);
alter table private.rate_limits enable row level security;

-- True when this hit is within the limit. Refused hits do not count, so waiting always helps.
create function private.hit(p_key text, p_limit integer, p_window interval, p_at timestamptz default null)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  now_at timestamptz;
  recent timestamptz[];
begin
  -- Makes the row or locks it, in one step.
  insert into private.rate_limits as r (key, hits, expires_at) values (p_key, '{}', 'infinity')
  on conflict (key) do update set key = excluded.key
  returning r.hits into recent;
  now_at := coalesce(p_at, clock_timestamp());

  select coalesce(array_agg(h order by h), '{}') into recent
  from unnest(recent) as h where h > now_at - p_window;
  if cardinality(recent) < p_limit then
    update private.rate_limits set hits = recent || now_at, expires_at = now_at + p_window
    where key = p_key;
    -- Keys can hold an address, so old ones go. A few at a time, and never waiting for a lock.
    delete from private.rate_limits where key in (
      select key from private.rate_limits where expires_at < now_at limit 20 for update skip locked
    );
    return true;
  end if;
  update private.rate_limits set hits = recent, expires_at = now_at + p_window where key = p_key;
  return false;
end;
$$;

create function public.hit_rate_limit(p_key text, p_limit integer, p_window interval)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select private.hit(p_key, p_limit, p_window);
$$;

grant execute on function
  public.gg_acquire_token(uuid, text, timestamptz),
  public.gg_save_token(uuid, text),
  public.gg_release_token(uuid, text, timestamptz),
  public.gg_take_call(text, text, timestamptz),
  public.gg_pause(text, timestamptz),
  public.hit_rate_limit(text, integer, interval)
to service_role;

-- ---------------------------------------------------------------------------
-- How each background job is doing. The jobs write it, staff read it.
-- ---------------------------------------------------------------------------
create table public.gg_sync_state (
  job          text primary key check (job <> ''),
  last_run_at  timestamptz,
  last_ok_at   timestamptz,
  last_error   text,
  calls_today  integer not null default 0 check (calls_today >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger set_updated_at before update on public.gg_sync_state
  for each row execute function private.set_updated_at();

alter table public.gg_sync_state enable row level security;

create policy "Staff read" on public.gg_sync_state for select to authenticated
  using ((select private.is_staff()));

grant select on public.gg_sync_state to authenticated;
grant select, insert, update, delete on public.gg_sync_state to service_role;
