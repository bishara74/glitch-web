-- T-033 · Check-in, no-shows and bookings that are over.
--
-- A no-show gives the seats away and deletes the booking in ggLeap without anybody looking. So it needs
-- proof: a look at every seat, and at the booking in ggLeap, from after the deadline. Without it we wait.
--
-- Locks in the order of 0007_bookings.sql and 0008_sync.sql: the stations, the bookings by id, then the
-- rows. `station_live` and then `station_sessions` come last, by station.

-- The last session on each station. Not on `station_live`, which everybody reads.
create table private.station_sessions (
  station_id  text primary key references public.stations (id),
  began_at    timestamptz not null,
  -- The first reading in which nobody played any more. Empty while it runs.
  ended_at    timestamptz,
  -- The booking that had the seat at that moment, or the one it was checked in for. It may be gone by
  -- the time somebody asks.
  booking_id  uuid
);
alter table private.station_sessions enable row level security;

create index bookings_running_idx on public.bookings (starts_at)
  where status in ('confirmed', 'checked_in');

-- ---------------------------------------------------------------------------
-- The rules
-- ---------------------------------------------------------------------------

-- The deadline. `confirmed_at` is when we knew the booking as it is now, so one that staff make or move
-- in ggLeap for a start in the past gets its minutes too.
create function private.no_show_at(p_booking public.bookings, p_minutes integer)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select greatest(p_booking.starts_at, p_booking.confirmed_at) + p_minutes * interval '1 minute';
$$;

-- When ggLeap last told us about the station's device: in the reading of its own kind, and only while it
-- is the station's.
create function private.read_at(p_station public.stations)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case p_station.device
    when 'pc' then (
      select m.synced_at from public.gg_machines m
      where m.uuid = p_station.ggleap_device_uuid and m.station_id = p_station.id
    )
    else (
      select c.synced_at from public.gg_consoles c
      where c.uuid = p_station.ggleap_device_uuid and c.station_id = p_station.id
    )
  end;
$$;

-- When somebody sat down for this booking. That is
--   * anybody who sat down from its start until the deadline;
--   * whoever is still there 5 minutes after the start, or at the deadline if that comes sooner, also
--     when another booking had the seat as they sat down: they are not just finishing;
--   * whoever sat down at most 10 minutes early or was still there at the start, unless another booking
--     had the seat since: that customer may log in again, or stay a few minutes.
-- A session runs until the first reading without it. So when we heard nothing for a while, it counts as
-- still running.
create function private.arrived_at(p_booking public.bookings)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select min(t.began_at)
  from private.station_sessions t cross join public.settings s
  cross join lateral (
    select private.no_show_at(p_booking, s.no_show_minutes) as deadline,
      coalesce(t.ended_at, (
        select private.read_at(st)
        from public.stations st join public.station_live l on l.station_id = st.id
        where st.id = t.station_id and l.state = 'playing'
      )) as ran_until
  ) x
  where t.station_id = any (p_booking.station_ids)
    and t.began_at <= x.deadline
    and t.began_at < p_booking.ends_at
    and (
      t.began_at >= p_booking.starts_at
      or x.ran_until >= least(p_booking.starts_at + interval '5 minutes', x.deadline)
      or (
        (t.began_at >= p_booking.starts_at - interval '10 minutes'
          or x.ran_until >= p_booking.starts_at)
        and (t.booking_id is null or t.booking_id = p_booking.id)
        and not exists (
          select from public.station_occupancy o
          where o.station_id = t.station_id and o.kind = 'booking' and o.booking_id <> p_booking.id
            and o.during && tstzrange(t.began_at, p_booking.starts_at)
        )
      )
    );
$$;

-- From after the deadline, and from now: when the tick was down, an old look says nothing. Nor does one
-- from the future, left by a clock that jumped ahead and back.
create function private.is_fresh(p_read_at timestamptz, p_deadline timestamptz, p_at timestamptz)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_read_at >= p_deadline and p_read_at between p_at - interval '2 minutes' and p_at;
$$;

-- Such times must go, and not only be ignored: the clock gets there, and then an old look would pass for
-- a new one. What we read of a device becomes old, and what a session did has happened by now. A tick
-- takes 10 seconds, so what is less than 15 ahead may be right. What is locked is being written anew.
create function private.forget_future(p_at timestamptz)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.gg_machines m set synced_at = p_at - interval '1 hour'
  where m.uuid in (
    select g.uuid from public.gg_machines g where g.synced_at > p_at + interval '15 seconds'
    for no key update skip locked
  );
  update public.gg_consoles c set synced_at = p_at - interval '1 hour'
  where c.uuid in (
    select g.uuid from public.gg_consoles g where g.synced_at > p_at + interval '15 seconds'
    for no key update skip locked
  );
  update private.station_sessions t
  set began_at = least(t.began_at, p_at), ended_at = least(t.ended_at, p_at)
  where t.station_id in (
    select o.station_id from private.station_sessions o
    where greatest(o.began_at, o.ended_at) > p_at + interval '15 seconds'
    for no key update skip locked
  );
$$;

-- What a confirmed booking becomes at `p_at`: `checked_in`, `no_show`, or null to wait.
create function private.visit_verdict(p_booking public.bookings, p_at timestamptz)
returns public.booking_status
language sql
stable
set search_path = ''
as $$
  select case
    when private.arrived_at(p_booking) is not null then 'checked_in'::public.booking_status
    when p_at < d.deadline or p_at >= p_booking.ends_at or not s.sync_enabled then null
    -- Whoever it is. Better a seat kept too long than one taken from somebody who is there.
    when seats.playing > 0 then 'checked_in'
    when seats.free = cardinality(p_booking.station_ids)
      -- ggLeap has the booking where we have it. If staff moved it, the customer is somewhere else.
      and exists (
        select from public.gg_bookings g
        where g.uuid = p_booking.ggleap_booking_uuid and g.state = 'live'
          and private.is_fresh(g.synced_at, d.deadline, p_at)
          and g.starts_at = p_booking.starts_at and g.ends_at = p_booking.ends_at
          and not exists (
            select from unnest(g.device_uuids) as there (uuid)
            where not exists (
              select from public.stations s
              where s.id = any (p_booking.station_ids) and s.ggleap_device_uuid = there.uuid
            )
          )
          and not exists (
            select from public.stations s
            where s.id = any (p_booking.station_ids)
              and coalesce(s.ggleap_device_uuid <> all (g.device_uuids), true)
          )
      )
      then 'no_show'
  end
  from public.settings s
  cross join lateral (
    select private.no_show_at(p_booking, s.no_show_minutes) as deadline
  ) d
  cross join lateral (
    select count(*) filter (where l.state = 'playing') as playing,
           count(*) filter (where l.state = 'free') as free
    from public.stations st
    join public.station_live l on l.station_id = st.id
    where st.id = any (p_booking.station_ids)
      and private.is_fresh(private.read_at(st), d.deadline, p_at)
  ) seats;
$$;

-- Until when a station that is in use is spoken for: the end of the visit that has it now. A walk-in has
-- no end.
create function private.session_end(p_station_id text, p_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select b.ends_at
  from public.station_occupancy o join public.bookings b on b.id = o.booking_id
  where o.station_id = p_station_id and o.during @> p_at and b.status = 'checked_in';
$$;

-- These sessions are of these bookings, so that they are not taken for the next one's.
create function private.claim_sessions(p_bookings uuid[])
returns void
language sql
volatile
set search_path = ''
as $$
  update private.station_sessions t set booking_id = mine.booking_id
  from (
    select o.station_id, b.id as booking_id
    from public.bookings b join private.station_sessions o on o.station_id = any (b.station_ids)
    where b.id = any (p_bookings) and o.booking_id is null
    order by o.station_id for no key update of o
  ) as mine
  where t.station_id = mine.station_id;
$$;

-- By its code: the log takes the digits of some ids for a phone number and hides them.
create function private.problem_with(p_booking_id uuid, p_sqlstate text)
returns text
language sql
stable
set search_path = ''
as $$
  select format('booking %s: %s', b.code, p_sqlstate) from public.bookings b where b.id = p_booking_id;
$$;

-- ---------------------------------------------------------------------------
-- The steps. Each answers with what went wrong, by booking: one odd booking does not stop the others.
-- ---------------------------------------------------------------------------

-- Right after the live state was saved. It waits for nobody; what is locked now is for the next tick.
create function public.check_in_arrivals(p_at timestamptz)
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ids uuid[];
  each uuid;
  booking public.bookings;
  arrived timestamptz;
  seats text[] := '{}';
  came uuid[] := '{}';
  problems text[] := '{}';
begin
  perform private.forget_future(p_at);
  ids := array(
    select b.id from public.bookings b
    where b.status = 'confirmed' and b.starts_at <= p_at + interval '10 minutes'
      and b.ends_at > p_at and private.arrived_at(b) is not null
    order by b.id
    for no key update skip locked
  );
  foreach each in array ids loop
    begin
      -- Read again under the lock.
      select * into booking from public.bookings b where b.id = each;
      arrived := private.arrived_at(booking);
      continue when booking.status <> 'confirmed' or arrived is null;
      update public.bookings b set status = 'checked_in', checked_in_at = arrived where b.id = each;
      seats := seats || booking.station_ids;
      came := came || each;
    exception when others then
      problems := problems || private.problem_with(each, sqlstate);
    end;
  end loop;

  -- The map says until when, without waiting for the next reading.
  update public.station_live l set busy_until = private.session_end(l.station_id, p_at)
  from (
    select o.station_id from public.station_live o
    where o.station_id = any (seats) and o.state = 'playing'
    order by o.station_id for no key update
  ) as mine
  where l.station_id = mine.station_id
    and l.busy_until is distinct from private.session_end(l.station_id, p_at);
  perform private.claim_sessions(came);
  return problems;
end;
$$;

create function public.end_no_shows(p_at timestamptz)
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ids uuid[];
  each uuid;
  booking public.bookings;
  verdict public.booking_status;
  came uuid[] := '{}';
  problems text[] := '{}';
begin
  -- With the locks of the sync, which takes no answer that is older than what is there. Now it does.
  if exists (
    select from public.gg_bookings g where g.synced_at > p_at + interval '15 seconds'
  ) then
    perform private.lock_stations(array(select s.id from public.stations s), null);
    update public.gg_bookings g set synced_at = p_at - interval '1 hour'
    where g.synced_at > p_at + interval '15 seconds';
  end if;
  perform private.forget_future(p_at);

  ids := array(
    select b.id from public.bookings b
    where b.status = 'confirmed' and b.starts_at <= p_at and b.ends_at > p_at
      and private.visit_verdict(b, p_at) is not null
  );
  if cardinality(ids) = 0 then return problems; end if;

  -- All of them, as in the sync, because a booking can move while this waits.
  perform private.lock_stations(array(select s.id from public.stations s), null);
  perform 1 from public.bookings b where b.id = any (ids) order by b.id for no key update;

  foreach each in array ids loop
    begin
      -- Whoever was faster may have moved, cancelled or checked it in.
      select * into booking from public.bookings b where b.id = each;
      continue when not found or booking.status <> 'confirmed';
      verdict := private.visit_verdict(booking, p_at);
      if verdict = 'checked_in' then
        update public.bookings b
        set status = 'checked_in', checked_in_at = coalesce(private.arrived_at(booking), p_at)
        where b.id = each;
        came := came || each;
      elsif verdict = 'no_show' then
        delete from public.station_occupancy o where o.booking_id = each;
        -- The trigger `queue_delete` writes the order for ggLeap.
        update public.bookings b set status = 'no_show' where b.id = each;
      end if;
    exception when others then
      problems := problems || private.problem_with(each, sqlstate);
    end;
  end loop;
  perform private.claim_sessions(came);
  return problems;
end;
$$;

-- What is over becomes `completed`, seen or not: nobody can tell any more, and nothing is deleted. Its
-- rows in `station_occupancy` stay, as they are past. It goes on when it is not over in ggLeap: staff made
-- it longer after its end, and the sync puts it there, or our clock had jumped ahead.
create function public.complete_bookings(p_at timestamptz)
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  each record;
  problems text[] := '{}';
begin
  for each in
    select b.id, b.status, b.checked_in_at
    from public.bookings b
    where b.id in (
        select o.id from public.bookings o
        where o.status in ('confirmed', 'checked_in') and o.starts_at <= p_at and o.ends_at <= p_at
          and not exists (
            select from public.gg_bookings g
            where g.uuid = o.ggleap_booking_uuid and g.state = 'live' and g.ends_at > p_at
          )
        union all
        select o.id from public.gg_bookings g
        join public.bookings o on o.ggleap_booking_uuid = g.uuid
        where o.status = 'completed' and g.state = 'live' and g.ends_at > p_at
          -- One that staff took off our seats has no rows, and stays closed.
          and (o.ends_at <= p_at or exists (
            select from public.station_occupancy t where t.booking_id = o.id
          ))
      )
      -- Asked of the row itself again, once it is locked.
      and (b.status = 'completed' or (b.status in ('confirmed', 'checked_in') and b.ends_at <= p_at))
    order by b.id
    for no key update of b skip locked
  loop
    begin
      update public.bookings b
      set status = case when each.status <> 'completed' then 'completed'::public.booking_status
                        when each.checked_in_at is null then 'confirmed' else 'checked_in' end
      where b.id = each.id;
    exception when others then
      problems := problems || private.problem_with(each.id, sqlstate);
    end;
  end loop;
  return problems;
end;
$$;

grant execute on function
  public.check_in_arrivals(timestamptz),
  public.end_no_shows(timestamptz),
  public.complete_bookings(timestamptz)
to service_role;

-- ---------------------------------------------------------------------------
-- The sync of bookings: one that staff changed is news, and its minutes start again
-- ---------------------------------------------------------------------------
alter function private.place_bookings(uuid[], timestamptz) rename to move_bookings;

create function private.place_bookings(p_bookings uuid[], p_at timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  before constant public.bookings[] := array(
    select b from public.bookings b where b.id = any (p_bookings)
  );
begin
  perform private.move_bookings(p_bookings, p_at);
  update public.bookings b set confirmed_at = p_at
  from unnest(before) as old
  where b.id = old.id and b.status = 'confirmed'
    and (b.status, b.starts_at, b.ends_at, b.station_ids)
        is distinct from (old.status, old.starts_at, old.ends_at, old.station_ids);
end;
$$;

-- ---------------------------------------------------------------------------
-- What a customer reads. As in 0014_customer_cancel.sql, with `late_minutes`: how long after the start
-- the seats are kept, while that still counts.
-- ---------------------------------------------------------------------------
create or replace function private.shown_booking(p_booking public.bookings, p_at timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_booking.id, 'code', p_booking.code, 'status', p_booking.status,
    'refusal_reason', p_booking.refusal_reason, 'device', p_booking.device,
    'station_ids', p_booking.station_ids, 'starts_at', p_booking.starts_at,
    'ends_at', p_booking.ends_at, 'controllers', p_booking.controllers,
    'request_expires_at', p_booking.request_expires_at,
    'login', private.shown_login(p_booking),
    'cancel', private.customer_cancel(p_booking, s.cancel_cutoff_minutes, p_at),
    'late_minutes', case
      when p_booking.status = 'confirmed' and p_at < p_booking.ends_at
           and p_at < private.no_show_at(p_booking, s.no_show_minutes)
      then s.no_show_minutes
    end
  )
  from public.settings s;
$$;

-- ---------------------------------------------------------------------------
-- The live sync. As in 0006_racing.sql, and it writes down who sat down and until when a seat is taken.
-- ---------------------------------------------------------------------------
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
      case when d.live = 'playing' then private.session_end(s.id, p_at) end as busy_until
    from public.stations s
    left join devices d on d.is_pc = (s.device = 'pc') and d.uuid = s.ggleap_device_uuid
    where s.ggleap_device_uuid is not null
      and case s.device when 'pc' then has_machines else has_consoles end
  ),
  -- All parts of this statement see `station_live` as it was before.
  sat_down as (
    insert into private.station_sessions as t (station_id, began_at, booking_id)
    select w.station_id, p_at, (
      select o.booking_id from public.station_occupancy o
      where o.station_id = w.station_id and o.kind = 'booking' and o.during @> p_at
    )
    from wanted w
    left join public.station_live old on old.station_id = w.station_id
    where w.state = 'playing' and old.state is distinct from 'playing'
    order by w.station_id
    on conflict (station_id) do update
    set began_at = excluded.began_at, ended_at = null, booking_id = excluded.booking_id
  ),
  got_up as (
    update private.station_sessions t set ended_at = p_at
    from wanted w join public.station_live old on old.station_id = w.station_id
    where t.station_id = w.station_id and w.state <> 'playing' and old.state = 'playing'
  )
  insert into public.station_live as l (station_id, state, busy_until)
  select w.station_id, w.state, w.busy_until
  from wanted w
  left join public.station_live old on old.station_id = w.station_id
  where old.station_id is null
     or (old.state, old.busy_until) is distinct from (w.state, w.busy_until)
  order by w.station_id
  on conflict (station_id) do update
  set state = excluded.state, busy_until = excluded.busy_until;

  if has_machines and has_consoles then
    update public.map_status set live_at = p_at where id = 1;
  end if;
end;
$$;
