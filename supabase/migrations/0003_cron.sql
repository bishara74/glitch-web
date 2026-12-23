-- T-012 · The clock. Every 30 seconds Postgres posts to /api/jobs/tick, and the app runs what is due.
--
-- Safe to run again: everything here is made only if missing, or replaced.

-- ---------------------------------------------------------------------------
-- One tick at a time
-- ---------------------------------------------------------------------------
create table if not exists private.tick_lease (
  id     smallint primary key default 1 check (id = 1),
  -- The tick that holds the lease. It holds until `until`, or until the tick gives it back.
  tick   uuid,
  until  timestamptz,
  constraint a_holder_has_an_end check ((tick is null) = (until is null))
);
insert into private.tick_lease default values on conflict (id) do nothing;
alter table private.tick_lease enable row level security;

-- Takes the lease and marks what is due as run, in one step. `p_jobs` is {"job name": seconds
-- between runs}. No row comes back while another tick holds the lease.
-- `p_at` is for tests; without it the database's clock decides, as in 0002.
create or replace function public.begin_tick(
  p_tick uuid,
  p_jobs jsonb,
  p_at timestamptz default null
)
returns table (started_at timestamptz, due text[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  lease private.tick_lease;
begin
  select * into strict lease from private.tick_lease l where l.id = 1 for update;
  -- Read after the lock: waiting for it takes time.
  started_at := coalesce(p_at, clock_timestamp());
  -- A lease that ends later than any can comes from a clock that jumped ahead and back, and is
  -- over. The extra second is for a clock that is set back a little while a tick runs.
  if lease.until > started_at and lease.until <= started_at + interval '26 seconds' then
    return;
  end if;
  -- A tick takes 10 seconds at most and its host ends it at 15. A dead one's lease is over before
  -- the next tick, 30 seconds later.
  update private.tick_lease l set tick = p_tick, until = started_at + interval '25 seconds'
  where l.id = 1;

  with claimed as (
    insert into public.gg_sync_state as s (job, last_run_at)
    select j.key, started_at from jsonb_each(p_jobs) as j
    on conflict (job) do update
    set last_run_at = excluded.last_run_at,
        -- In UTC, as ggLeap counts its day.
        calls_today = case
          when (s.last_run_at at time zone 'UTC')::date = (started_at at time zone 'UTC')::date
          then s.calls_today else 0 end
    -- Half a tick early is on time: ticks are never exactly 30 seconds apart. It also means that a
    -- second post right after the first finds nothing to do.
    where s.last_run_at is null
       or s.last_run_at
          <= started_at - make_interval(secs => (p_jobs ->> s.job)::float8 - 15)
       -- Left by a clock that jumped ahead.
       or s.last_run_at > started_at + interval '1 second'
    returning s.job
  )
  select coalesce(array_agg(c.job order by c.job), '{}') into due from claimed c;
  return next;
end;
$$;

-- Writes how each job went: [{"name", "ok", "calls", "error"}]. False when the lease is no longer
-- this tick's; nothing is written then, because a newer tick may have written already.
create or replace function public.finish_tick(
  p_tick uuid,
  p_results jsonb,
  p_release boolean,
  p_at timestamptz default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  lease private.tick_lease;
  now_at timestamptz;
begin
  select * into strict lease from private.tick_lease l where l.id = 1 for update;
  now_at := coalesce(p_at, clock_timestamp());
  if lease.tick is distinct from p_tick or lease.until <= now_at then
    return false;
  end if;

  update public.gg_sync_state s
  set last_ok_at = case when r.ok then now_at else s.last_ok_at end,
      last_error = case when r.ok then null else left(r.error, 500) end,
      calls_today = s.calls_today + r.calls
  from jsonb_to_recordset(p_results) as r (name text, ok boolean, calls integer, error text)
  where s.job = r.name;

  if p_release then
    update private.tick_lease l set tick = null, until = null where l.id = 1;
  end if;
  return true;
end;
$$;

grant execute on function
  public.begin_tick(uuid, jsonb, timestamptz),
  public.finish_tick(uuid, jsonb, boolean, timestamptz)
to service_role;

-- ---------------------------------------------------------------------------
-- The clock itself
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

-- Posts to the app. Does nothing until Vault holds both `app_url` and `job_secret`
-- (docs/RUNBOOK.md); no value belongs in a migration.
create or replace function private.send_tick()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  app_url text;
  job_secret text;
begin
  -- Pasting often adds a space or a line end.
  select btrim(s.decrypted_secret, E' \t\r\n') into app_url
  from vault.decrypted_secrets s where s.name = 'app_url';
  select btrim(s.decrypted_secret, E' \t\r\n') into job_secret
  from vault.decrypted_secrets s where s.name = 'job_secret';
  if coalesce(app_url, '') = '' or coalesce(job_secret, '') = '' then
    return null;
  end if;
  -- The secret travels there, so plain http is for the local stack only. The value is not repeated.
  if app_url !~ '^(https://[^/@?#\s]+|http://(host\.docker\.internal|localhost|127\.0\.0\.1)(:\d+)?)/?$' then
    raise exception 'app_url in Vault must be https:// and a host, with no path';
  end if;
  -- pg_net takes a request off this list when it sends it. If its worker stops, one waits here, and
  -- not one more, with the secret inside, every 30 seconds.
  if exists (select from net.http_request_queue q where q.url like '%/api/jobs/tick') then
    return null;
  end if;
  return net.http_post(
    url := rtrim(app_url, '/') || '/api/jobs/tick',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || job_secret,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    -- A tick takes 10 seconds at most; the rest is for a server that has to start first.
    timeout_milliseconds := 20000
  );
end;
$$;

-- 2,880 ticks a day each leave a run record, and an answer. Neither goes away by itself.
create or replace function private.clean_tick_history()
returns void
language sql
set search_path = ''
as $$
  delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval '1 day';
  delete from net._http_response where created < now() - interval '6 hours';
$$;

-- The same name again changes the job instead of adding one.
select cron.schedule('tick', '30 seconds', 'select private.send_tick()');
select cron.schedule('clean-tick-history', '17 * * * *', 'select private.clean_tick_history()');
