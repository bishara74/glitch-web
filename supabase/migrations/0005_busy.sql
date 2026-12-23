-- T-021 · The lock on a station's time, what a visitor may see of it, and the live feed of the map.
--
-- `station_occupancy` is the lock, for staff only. `station_busy` is its public copy, made by a
-- trigger, and holds nothing about people or bookings.

create extension if not exists btree_gist with schema extensions;

create type public.occupancy_kind as enum ('booking', 'hold', 'block');
create type public.busy_kind as enum ('booked', 'held', 'blocked');

-- ---------------------------------------------------------------------------
-- The lock: one row per station and stretch of time
-- ---------------------------------------------------------------------------
create table public.station_occupancy (
  id          uuid primary key default gen_random_uuid(),
  station_id  text not null references public.stations (id),
  during      tstzrange not null,
  kind        public.occupancy_kind not null,
  -- T-023 adds the reference to `bookings`.
  booking_id  uuid,
  hold_key    uuid,
  expires_at  timestamptz,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint station_no_overlap exclude using gist (station_id with =, during with &&),
  -- From a real moment up to, but not including, another one. So 20:00 to 21:00 and 21:00 to 22:00
  -- fit together, and the map always has two times to show.
  constraint during_has_both_ends check (
    coalesce(isfinite(lower(during)) and isfinite(upper(during)), false)
    and lower_inc(during) and not upper_inc(during)
  ),
  -- JavaScript drops microseconds, so without this the map and the lock could disagree about an
  -- overlap.
  constraint during_is_whole_minutes check (
    extract(second from lower(during) at time zone 'UTC') = 0
    and extract(second from upper(during) at time zone 'UTC') = 0
  ),
  constraint kind_has_its_columns check (
    (booking_id is not null) = (kind = 'booking')
    and (hold_key is not null) = (kind = 'hold')
    and (expires_at is not null) = (kind = 'hold')
  )
);

create trigger set_updated_at before update on public.station_occupancy
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- The public copy. Every write here is sent to every open map and paid for.
-- ---------------------------------------------------------------------------
create table public.station_busy (
  -- The id of the row in `station_occupancy`. A deletion sends an open map this and nothing else.
  id          uuid primary key,
  station_id  text not null references public.stations (id),
  kind        public.busy_kind not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null
);
comment on table public.station_busy is
  'Anyone can read this. No booking, no person, not even when a row was made.';

-- The map reads what has not ended; the rest grows for years.
create index station_busy_ends_at_idx on public.station_busy (ends_at);

create function private.copy_occupancy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  seen_as public.busy_kind;
begin
  if tg_op = 'DELETE' then
    delete from public.station_busy where id = old.id;
    return null;
  end if;

  seen_as := case new.kind when 'booking' then 'booked' when 'hold' then 'held' else 'blocked' end;

  if tg_op = 'INSERT' then
    insert into public.station_busy (id, station_id, kind, starts_at, ends_at)
    values (new.id, new.station_id, seen_as, lower(new.during), upper(new.during));
  else
    -- Only when a visitor would see a difference.
    update public.station_busy b
    set id = new.id, station_id = new.station_id, kind = seen_as,
        starts_at = lower(new.during), ends_at = upper(new.during)
    where b.id = old.id
      and (b.id, b.station_id, b.kind, b.starts_at, b.ends_at)
        is distinct from (new.id, new.station_id, seen_as, lower(new.during), upper(new.during));
  end if;
  return null;
end;
$$;

create trigger copy_to_station_busy
  after insert or update or delete on public.station_occupancy
  for each row execute function private.copy_occupancy();

-- ---------------------------------------------------------------------------
-- Who reads. Nobody writes yet: T-023 brings the functions that do.
-- ---------------------------------------------------------------------------
alter table public.station_occupancy enable row level security;
alter table public.station_busy enable row level security;

create policy "Staff read" on public.station_occupancy for select to authenticated
  using ((select private.is_staff()));
create policy "Everyone reads" on public.station_busy for select to anon, authenticated using (true);

grant select on public.station_occupancy to authenticated, service_role;
grant select on public.station_busy to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The live feed. Never add a table that holds something private (a deletion is sent to everybody,
-- past the rules above) or one that is written often, such as `map_status`.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.station_live, public.station_busy;

-- ---------------------------------------------------------------------------
-- Everything the map needs, in one trip and as of one moment. The names are those of `MapSnapshot`
-- in src/features/map/snapshot.ts; the server adds the prices.
-- ---------------------------------------------------------------------------
create function public.map_snapshot()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'readAt', now(),
    'liveAt', m.live_at,
    'live', (
      select coalesce(jsonb_object_agg(l.station_id, jsonb_build_object(
        'state', l.state, 'busyUntil', l.busy_until
      )), '{}') from public.station_live l
    ),
    'busy', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'stationId', b.station_id, 'from', b.starts_at, 'to', b.ends_at
      ) order by b.starts_at, b.station_id), '[]')
      from public.station_busy b where b.ends_at > now()
    ),
    'closedStations', (
      select coalesce(jsonb_agg(s.id order by s.id), '[]') from public.stations s
      where not s.active or s.ggleap_device_uuid is null
    ),
    'rules', jsonb_build_object(
      'minMinutes', r.min_booking_minutes,
      'maxMinutes', r.max_booking_minutes,
      'stepMinutes', r.slot_step_minutes,
      'horizonDays', r.booking_horizon_days,
      'leadMinutes', r.lead_time_minutes,
      'walkinBufferMinutes', r.walkin_buffer_minutes,
      'maxStations', r.max_stations_per_booking,
      'bookingEnabled', r.booking_enabled
    ),
    'schedule', jsonb_build_object(
      'hours', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'weekday', h.weekday, 'opens', h.opens, 'closes', h.closes, 'closed', h.closed
        ) order by h.weekday), '[]') from public.opening_hours h
      ),
      -- Two days back, because last night's closure still counts after midnight, in any time zone,
      -- and up to the last day that can be booked. The list grows for years, and Postgres takes
      -- dates that no browser can read, such as 'infinity'.
      'closures', (
        select coalesce(jsonb_agg(c.date order by c.date), '[]') from public.closures c
        where c.date between (now() at time zone 'UTC')::date - 2
                         and (now() at time zone 'UTC')::date + r.booking_horizon_days + 1
      ),
      'utcOffsetMinutes', r.utc_offset_override_minutes
    )
  )
  from public.settings_public r cross join public.map_status m;
$$;

grant execute on function public.map_snapshot() to service_role;
