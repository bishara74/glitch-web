-- T-073: racing has its own booking lengths and starts, and ggLeap sees R1 as a console.
alter type public.device_kind add value 'race';

alter table public.settings
  add column race_min_booking_minutes integer not null default 30 check (race_min_booking_minutes > 0),
  add column race_max_booking_minutes integer not null default 180,
  add column race_slot_step_minutes integer not null default 30 check (race_slot_step_minutes > 0),
  add constraint race_longest_is_not_below_shortest
    check (race_max_booking_minutes >= race_min_booking_minutes);

-- Add the public rules to the existing view without changing its read-only grants.
create or replace view public.settings_public as
select
  min_booking_minutes,
  max_booking_minutes,
  slot_step_minutes,
  booking_horizon_days,
  lead_time_minutes,
  cancel_cutoff_minutes,
  no_show_minutes,
  hold_minutes,
  max_stations_per_booking,
  max_active_bookings,
  walkin_buffer_minutes,
  show_price_estimate,
  booking_enabled,
  utc_offset_override_minutes,
  race_min_booking_minutes,
  race_max_booking_minutes,
  race_slot_step_minutes
from public.settings;

-- R1 is linked to a console, just like the PS5s. A failed console read leaves both kinds alone.
create or replace function public.save_live_sync(p_at timestamptz, p_machines jsonb, p_consoles jsonb)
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
    select true as is_pc, d.uuid, d.live
    from jsonb_to_recordset(case when has_machines then p_machines else '[]' end)
      as d (uuid uuid, live public.station_live_state)
    union all
    select false, d.uuid, d.live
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
    left join devices d on d.is_pc = (s.device = 'pc') and d.uuid = s.ggleap_device_uuid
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

-- Give the browser the same device-specific rules used by booking validation.
create or replace function public.map_snapshot()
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
      'raceMinMinutes', r.race_min_booking_minutes,
      'raceMaxMinutes', r.race_max_booking_minutes,
      'raceStepMinutes', r.race_slot_step_minutes,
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
