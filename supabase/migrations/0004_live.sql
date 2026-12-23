-- T-013 · The live sync: what ggLeap says about each device, and what a visitor may see of it.
--
-- `gg_machines` and `gg_consoles` are for staff. `station_live` and `map_status` are public, and hold
-- nothing about people. One function writes all four, in one transaction.

create type public.station_live_state as enum ('free', 'playing', 'offline');

-- ---------------------------------------------------------------------------
-- What ggLeap last said. Nobody edits these rows; a device that ggLeap drops is dropped here.
-- ---------------------------------------------------------------------------
create table public.gg_machines (
  uuid        uuid primary key,
  name        text not null,
  -- As linked in `stations` at the last sync; `stations.ggleap_device_uuid` decides. Empty: not linked.
  station_id  text references public.stations (id),
  -- ggLeap's own word. What it means for a customer is in src/server/jobs/live-state.ts.
  state       text not null,
  -- The customer who is signed in. Empty for a guest, too.
  user_uuid   uuid,
  raw         jsonb not null,
  synced_at   timestamptz not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on column public.gg_machines.raw is 'Chosen fields for support. No names of people.';

create table public.gg_consoles (
  uuid        uuid primary key,
  name        text not null,
  station_id  text references public.stations (id),
  in_use      boolean not null,
  users       uuid[] not null,
  -- How many. ggLeap sends their names, which we do not keep.
  guests      integer not null check (guests >= 0),
  raw         jsonb not null,
  synced_at   timestamptz not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on column public.gg_consoles.raw is 'Chosen fields for support. No names of people.';

create trigger set_updated_at before update on public.gg_machines
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.gg_consoles
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- What the map shows. Every write here is sent to every open map and paid for, so a row is written
-- only when it says something new. A station without a linked device has no row.
-- ---------------------------------------------------------------------------
create table public.station_live (
  station_id  text primary key references public.stations (id),
  state       public.station_live_state not null,
  busy_until  timestamptz,
  updated_at  timestamptz not null default now()
);

create trigger set_updated_at before update on public.station_live
  for each row execute function private.set_updated_at();

create table public.map_status (
  id       smallint primary key check (id = 1),
  -- The last sync in which ggLeap told us about the PCs and the consoles.
  live_at  timestamptz
);
insert into public.map_status (id) values (1);

-- ---------------------------------------------------------------------------
-- Who reads. Nobody writes but the function below, not even an owner.
-- ---------------------------------------------------------------------------
alter table public.gg_machines enable row level security;
alter table public.gg_consoles enable row level security;
alter table public.station_live enable row level security;
alter table public.map_status enable row level security;

create policy "Staff read" on public.gg_machines for select to authenticated
  using ((select private.is_staff()));
create policy "Staff read" on public.gg_consoles for select to authenticated
  using ((select private.is_staff()));
create policy "Everyone reads" on public.station_live for select to anon, authenticated using (true);
create policy "Everyone reads" on public.map_status for select to anon, authenticated using (true);

grant select on public.gg_machines, public.gg_consoles to authenticated, service_role;
grant select on public.station_live, public.map_status to anon, authenticated, service_role;

-- The job reads the opening hours before every sync, and so does every open map.
alter table public.opening_hours add constraint whole_minutes
  check (extract(second from opens) = 0 and extract(second from closes) = 0);

-- ---------------------------------------------------------------------------
-- The two steps of the job
-- ---------------------------------------------------------------------------

-- Everything the job needs to decide whether to ask ggLeap now, in one trip.
create function public.live_sync_context(p_at timestamptz)
returns table (
  sync_enabled boolean,
  utc_offset_minutes integer,
  hours jsonb,
  closures text[],
  live_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select
    s.sync_enabled,
    s.utc_offset_override_minutes,
    (select coalesce(jsonb_agg(jsonb_build_object(
       'weekday', h.weekday, 'opens', h.opens, 'closes', h.closes, 'closed', h.closed
     )), '[]') from public.opening_hours h),
    -- Only the days around: the list grows for years.
    (select coalesce(array_agg(c.date::text), '{}') from public.closures c
     where c.date between (p_at at time zone 'UTC')::date - 2 and (p_at at time zone 'UTC')::date + 2),
    m.live_at
  from public.settings s cross join public.map_status m;
$$;

-- Writes what ggLeap answered at `p_at`. A kind that did not answer is null, and everything about it
-- stays as it was. `live` is the state a customer sees.
create function public.save_live_sync(p_at timestamptz, p_machines jsonb, p_consoles jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  has_machines constant boolean := coalesce(jsonb_typeof(p_machines) = 'array', false);
  has_consoles constant boolean := coalesce(jsonb_typeof(p_consoles) = 'array', false);
begin
  if has_machines then
    insert into public.gg_machines as g (uuid, name, station_id, state, user_uuid, raw, synced_at)
    select d.uuid, d.name, s.id, d.state, d.user_uuid, d.raw, p_at
    from jsonb_to_recordset(p_machines)
      as d (uuid uuid, name text, state text, user_uuid uuid, raw jsonb)
    left join public.stations s on s.ggleap_device_uuid = d.uuid
    on conflict (uuid) do update
    set name = excluded.name, station_id = excluded.station_id, state = excluded.state,
        user_uuid = excluded.user_uuid, raw = excluded.raw, synced_at = excluded.synced_at;

    delete from public.gg_machines g
    where not exists (
      select from jsonb_to_recordset(p_machines) as d (uuid uuid) where d.uuid = g.uuid
    );
  end if;

  if has_consoles then
    insert into public.gg_consoles as g
      (uuid, name, station_id, in_use, users, guests, raw, synced_at)
    select d.uuid, d.name, s.id, d.in_use, d.users, d.guests, d.raw, p_at
    from jsonb_to_recordset(p_consoles)
      as d (uuid uuid, name text, in_use boolean, users uuid[], guests integer, raw jsonb)
    left join public.stations s on s.ggleap_device_uuid = d.uuid
    on conflict (uuid) do update
    set name = excluded.name, station_id = excluded.station_id, in_use = excluded.in_use,
        users = excluded.users, guests = excluded.guests, raw = excluded.raw,
        synced_at = excluded.synced_at;

    delete from public.gg_consoles g
    where not exists (
      select from jsonb_to_recordset(p_consoles) as d (uuid uuid) where d.uuid = g.uuid
    );
  end if;

  delete from public.station_live l
  using public.stations s
  where s.id = l.station_id and s.ggleap_device_uuid is null;

  with devices as (
    select 'pc'::public.device_kind as device, d.uuid, d.live
    from jsonb_to_recordset(case when has_machines then p_machines else '[]' end)
      as d (uuid uuid, live public.station_live_state)
    union all
    select 'ps5', d.uuid, d.live
    from jsonb_to_recordset(case when has_consoles then p_consoles else '[]' end)
      as d (uuid uuid, live public.station_live_state)
  ),
  wanted as (
    select
      s.id as station_id,
      -- Linked, but not in ggLeap's answer.
      coalesce(d.live, 'offline') as state,
      -- THE PLACE for the end of a session (section 5.4 of the plan): the end of the booking it
      -- belongs to, or `console_sessions.expected_end`. Empty while neither table exists.
      null::timestamptz as busy_until
    from public.stations s
    left join devices d on d.device = s.device and d.uuid = s.ggleap_device_uuid
    where s.ggleap_device_uuid is not null
      and case s.device when 'pc' then has_machines else has_consoles end
  )
  insert into public.station_live as l (station_id, state, busy_until)
  select w.station_id, w.state, w.busy_until
  from wanted w
  left join public.station_live old on old.station_id = w.station_id
  where old.station_id is null
     or (old.state, old.busy_until) is distinct from (w.state, w.busy_until)
  on conflict (station_id) do update
  set state = excluded.state, busy_until = excluded.busy_until;

  if has_machines and has_consoles then
    update public.map_status set live_at = p_at where id = 1;
  end if;
end;
$$;

grant execute on function
  public.live_sync_context(timestamptz),
  public.save_live_sync(timestamptz, jsonb, jsonb)
to service_role;
