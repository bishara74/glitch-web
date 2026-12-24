-- T-023 · Bookings, holds and cancelling, and every booking rule checked where nobody gets around it.
--
-- `station_no_overlap` on `station_occupancy` (0005_busy.sql) is what makes a double booking
-- impossible. The functions here make the refusals clean: they say why, and name the stations.
--
-- Whoever writes to `station_occupancy` takes locks in this order, or two requests can end in a
-- deadlock: the idempotency key, the hold key, the customer, the stations by id, then the rows.

create type public.booking_status as enum
  ('pending_sync', 'confirmed', 'checked_in', 'completed', 'cancelled', 'no_show', 'failed');
create type public.booking_source as enum ('web', 'admin', 'ggleap');
create type public.booking_canceller as enum ('customer', 'staff', 'ggleap');

-- THE list of reasons a request is refused with. src/server/booking/answers.ts repeats it for the
-- app and a test compares the two.
create type private.booking_refusal as enum (
  -- Taking or holding stations
  'booking_off',              -- `booking_enabled` is off
  'no_stations',
  'too_many_stations',        -- more than `max_stations_per_booking`
  'mixed_devices',
  'length_not_allowed',       -- under the shortest, over the longest, or between two steps
  'too_soon',                 -- in the past, or within `lead_time_minutes`
  'too_far',                  -- past `booking_horizon_days`
  'outside_hours',            -- before opening, past closing, or on a closed day
  'start_not_offered',        -- open then, but between two steps or the second 01:00 of autumn
  'station_unavailable',      -- unknown, inactive, without a ggLeap device, or offline
  'station_taken',            -- booked, blocked, or held by somebody else
  'station_in_use',           -- a walk-in is on it, and the start is within `walkin_buffer_minutes`
  -- Booking
  'invalid_customer',         -- no name or not an E.164 phone
  'unknown_profile',          -- no such account, or a deleted one
  'controllers_not_allowed',  -- PS5 needs 1 to 4, everything else none
  'customer_paused',
  'too_many_bookings',        -- `max_active_bookings`
  'key_reused',               -- the idempotency key belongs to a different request
  -- Cancelling
  'not_found',                -- also when the booking is somebody else's
  'not_allowed',              -- `p_actor` is not staff
  'too_late',                 -- within `cancel_cutoff_minutes`
  'not_cancellable'           -- it has ended, or is over in another way
);

-- ---------------------------------------------------------------------------
-- bookings
-- ---------------------------------------------------------------------------
create table public.bookings (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  -- Signing in is optional. The phone is what every booking of ours has.
  profile_id           uuid references public.profiles (id) on delete set null,
  customer_name        text check (char_length(customer_name) <= 100 and btrim(customer_name) <> ''),
  customer_phone       text check (customer_phone ~ '^\+[1-9][0-9]{6,14}$'),
  device               public.device_kind not null,
  -- Cancelling deletes the rows of `station_occupancy`, so what was booked is kept here. Whoever
  -- moves a booking changes both.
  station_ids          text[] not null
    check (cardinality(station_ids) > 0 and array_position(station_ids, null) is null),
  status               public.booking_status not null default 'pending_sync',
  starts_at            timestamptz not null,
  ends_at              timestamptz not null,
  controllers          integer check (controllers between 1 and 4),
  whole_room_zone_id   text references public.zones (id),
  source               public.booking_source not null default 'web',
  ggleap_booking_uuid  uuid unique,
  idempotency_key      uuid unique,
  -- What was asked for with that key, as a hash.
  request_hash         text,
  estimated_total_ils  numeric(8, 2) check (estimated_total_ils >= 0),
  checked_in_at        timestamptz,
  cancelled_at         timestamptz,
  cancelled_by         public.booking_canceller,
  cancelled_by_id      uuid references public.profiles (id) on delete set null,
  cancel_reason        text check (char_length(cancel_reason) <= 500),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint ends_after_it_starts check (
    isfinite(starts_at) and isfinite(ends_at) and starts_at < ends_at
  ),
  constraint our_bookings_have_a_customer check (
    source = 'ggleap'
    or (customer_name is not null and customer_phone is not null and idempotency_key is not null)
  ),
  constraint controllers_belong_to_ps5 check (
    case when device = 'ps5' then controllers is not null or source = 'ggleap'
         else controllers is null end
  ),
  constraint a_cancelled_booking_says_when_and_by_whom check (
    (cancelled_at is not null) = (status = 'cancelled')
    and (cancelled_by is not null) = (status = 'cancelled')
  )
);
comment on column public.bookings.cancel_reason is 'The customer can read this. No private notes.';

create index bookings_profile_id_idx on public.bookings (profile_id);
create index bookings_cancelled_by_id_idx on public.bookings (cancelled_by_id)
  where cancelled_by_id is not null;
-- For the number of bookings a customer still has.
create index bookings_open_by_phone_idx on public.bookings (customer_phone, ends_at)
  where status in ('pending_sync', 'confirmed', 'checked_in');

create trigger set_updated_at before update on public.bookings
  for each row execute function private.set_updated_at();

alter table public.bookings enable row level security;
create policy "Own bookings, or any for staff" on public.bookings for select to authenticated
  using (profile_id = (select auth.uid()) or (select private.is_staff()));
-- Nobody writes directly, not even our server: the functions below do.
grant select on public.bookings to authenticated, service_role;

alter table public.station_occupancy
  add constraint station_occupancy_booking_id_fkey
  foreign key (booking_id) references public.bookings (id) on delete cascade;
create index station_occupancy_booking_id_idx on public.station_occupancy (booking_id)
  where booking_id is not null;
create index station_occupancy_hold_key_idx on public.station_occupancy (hold_key)
  where hold_key is not null;
create index station_occupancy_expires_at_idx on public.station_occupancy (expires_at)
  where expires_at is not null;

-- ---------------------------------------------------------------------------
-- The center's clock: the same maths as src/lib/time.ts. Change one and change the other;
-- agreement.db.test.ts runs both on the same cases. Lengths are in hours, never "1 day", because a
-- day follows the time zone of whoever is connected.
-- ---------------------------------------------------------------------------

-- What the clock on the wall shows. `p_offset` is `utc_offset_override_minutes`.
create function private.wall_clock(p_moment timestamptz, p_offset integer)
returns timestamp
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_offset is null then return p_moment at time zone 'Asia/Hebron'; end if;
  return (p_moment at time zone 'UTC') + make_interval(mins => p_offset);
end;
$$;

-- `offsetAt`: how far that clock is ahead of UTC.
create function private.center_offset(p_moment timestamptz, p_offset integer)
returns interval
language plpgsql
stable
set search_path = ''
as $$
begin
  return private.wall_clock(p_moment, p_offset) - (p_moment at time zone 'UTC');
end;
$$;

-- `momentAt`: when the clock shows a time, in minutes from the start of the day. Of two equal times
-- in autumn the first (`at time zone` picks the second); a time that spring skips is read as if the
-- clock had not changed yet.
create function private.center_moment(p_day date, p_minutes integer, p_offset integer)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  wall constant timestamptz := (p_day + make_interval(mins => p_minutes)) at time zone 'UTC';
  before constant interval := private.center_offset(wall - interval '24 hours', p_offset);
  after constant interval := private.center_offset(wall + interval '24 hours', p_offset);
begin
  if private.center_offset(wall - before, p_offset) <> before
     and private.center_offset(wall - after, p_offset) = after then
    return wall - after;
  end if;
  return wall - before;
end;
$$;

-- `openingPeriod`: both empty on a closed day.
create function private.opening_period(
  p_day date, p_offset integer, out opens_at timestamptz, out closes_at timestamptz
)
language plpgsql
stable
set search_path = ''
as $$
declare
  hours public.opening_hours;
  opens integer;
  closes integer;
begin
  select * into hours from public.opening_hours h where h.weekday = extract(dow from p_day);
  if not found or hours.closed or exists (select from public.closures c where c.date = p_day) then
    return;
  end if;
  opens := extract(epoch from hours.opens) / 60;
  closes := extract(epoch from hours.closes) / 60;
  if closes <= opens then closes := closes + 24 * 60; end if;
  opens_at := private.center_moment(p_day, opens, p_offset);
  closes_at := private.center_moment(p_day, closes, p_offset);
end;
$$;

-- `businessDay`: 01:00 belongs to the evening before while that period is open.
create function private.business_day(p_moment timestamptz, p_offset integer)
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  today constant date := private.wall_clock(p_moment, p_offset)::date;
  period record;
begin
  period := private.opening_period(today - 1, p_offset);
  if p_moment >= period.opens_at and p_moment < period.closes_at then
    return today - 1;
  end if;
  return today;
end;
$$;

-- ---------------------------------------------------------------------------
-- The rules
-- ---------------------------------------------------------------------------

-- Why these times can't be booked at `p_at`, or null. The same answers as `startTimes` and
-- `longestFrom` in src/features/booking/slots.ts.
create function private.window_refusal(
  p_at timestamptz, p_device public.device_kind, p_starts_at timestamptz, p_ends_at timestamptz
)
returns private.booking_refusal
language plpgsql
stable
set search_path = ''
as $$
declare
  rules public.settings;
  shortest integer;
  longest integer;
  step integer;
  minutes numeric;
  today date;
  start_day date;
  day date;
  period record;
  reason private.booking_refusal := 'outside_hours';
begin
  select * into strict rules from public.settings;
  if p_device = 'race' then
    shortest := rules.race_min_booking_minutes;
    longest := rules.race_max_booking_minutes;
    step := rules.race_slot_step_minutes;
  else
    shortest := rules.min_booking_minutes;
    longest := rules.max_booking_minutes;
    step := rules.slot_step_minutes;
  end if;

  if not coalesce(isfinite(p_starts_at) and isfinite(p_ends_at), false) then
    return 'length_not_allowed';
  end if;
  minutes := extract(epoch from p_ends_at - p_starts_at) / 60;
  if minutes < shortest or minutes > longest or mod(minutes - shortest, step) <> 0 then
    return 'length_not_allowed';
  end if;
  if p_starts_at < p_at + rules.lead_time_minutes * interval '1 minute' then
    return 'too_soon';
  end if;
  -- Well past the last day, so that the dates below stay ones Postgres can count with.
  if p_starts_at > p_at + (rules.booking_horizon_days + 3) * interval '24 hours' then
    return 'too_far';
  end if;

  today := private.business_day(p_at, rules.utc_offset_override_minutes);
  start_day := private.wall_clock(p_starts_at, rules.utc_offset_override_minutes)::date;
  -- 01:00 is a start of the evening before. Where two periods overlap, one that fits is enough.
  foreach day in array array[start_day - 1, start_day] loop
    period := private.opening_period(day, rules.utc_offset_override_minutes);
    continue when period.opens_at is null
      or p_starts_at < period.opens_at or p_starts_at >= period.closes_at;

    if mod(extract(epoch from p_starts_at - period.opens_at) / 60, step) <> 0
       -- The clock showed this time an hour ago already.
       or private.wall_clock(p_starts_at, rules.utc_offset_override_minutes)
          = private.wall_clock(p_starts_at - interval '1 hour', rules.utc_offset_override_minutes)
    then
      reason := 'start_not_offered';
    elsif p_ends_at > period.closes_at then
      reason := 'outside_hours';
    elsif day >= today + rules.booking_horizon_days then
      reason := 'too_far';
    elsif day < today then
      reason := 'too_soon';
    else
      return null;
    end if;
  end loop;
  return reason;
end;
$$;

-- What is wrong with each station, for those that can't be had. A hold counts until it expires,
-- whether or not its row was cleaned up, and never against its own key.
create function private.station_refusals(
  p_at timestamptz, p_station_ids text[], p_starts_at timestamptz, p_ends_at timestamptz,
  p_hold_key uuid
)
returns table (station_id text, reason private.booking_refusal)
language sql
stable
set search_path = ''
as $$
  select found.id, found.reason
  from (
    select
      wanted.id,
      case
        when s.id is null or not s.active or s.ggleap_device_uuid is null or l.state = 'offline'
          then 'station_unavailable'::private.booking_refusal
        when exists (
          select from public.station_occupancy o
          where o.station_id = wanted.id
            and o.during && tstzrange(p_starts_at, p_ends_at)
            and (o.kind <> 'hold'
                 or (o.expires_at > p_at and o.hold_key is distinct from p_hold_key))
        ) then 'station_taken'
        when l.state = 'playing'
          and p_starts_at <= p_at + r.walkin_buffer_minutes * interval '1 minute'
          and (l.busy_until is null or l.busy_until > p_starts_at)
          then 'station_in_use'
      end as reason
    from unnest(p_station_ids) as wanted (id)
    cross join public.settings r
    left join public.stations s on s.id = wanted.id
    left join public.station_live l on l.station_id = wanted.id
  ) as found
  where found.reason is not null;
$$;

create function private.refusal(p_reason private.booking_refusal, p_stations text[] default '{}')
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('ok', false, 'reason', p_reason, 'stations', to_jsonb(p_stations));
$$;

-- Everything about a choice of stations and times that does not depend on who asks. Null: all fine.
-- Every station with a problem is named, so that a customer fixes them in one go.
create function private.choice_refusal(
  p_at timestamptz, p_station_ids text[], p_starts_at timestamptz, p_ends_at timestamptz,
  p_hold_key uuid
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  devices public.device_kind[];
  window_reason private.booking_refusal;
  worst private.booking_refusal;
  stations text[];
begin
  select array_agg(distinct s.device) into devices
  from public.stations s where s.id = any (p_station_ids);
  if devices is null then
    return private.refusal('station_unavailable', p_station_ids);
  end if;
  if cardinality(devices) > 1 then
    return private.refusal('mixed_devices');
  end if;

  window_reason := private.window_refusal(p_at, devices[1], p_starts_at, p_ends_at);
  if window_reason is not null then
    return private.refusal(window_reason);
  end if;

  -- `min` picks the first in the order of the type.
  select min(r.reason), array_agg(r.station_id order by r.station_id collate "C")
  into worst, stations
  from private.station_refusals(p_at, p_station_ids, p_starts_at, p_ends_at, p_hold_key) r;
  if worst is not null then
    return private.refusal(worst, stations);
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Locks. All end with the transaction.
-- ---------------------------------------------------------------------------
create function private.lock_key(p_kind text, p_key text)
returns void
language sql
volatile
set search_path = ''
as $$
  -- Two keys with one hash only wait for each other.
  select pg_advisory_xact_lock(hashtext('booking:' || p_kind), hashtext(p_key));
$$;

-- These stations and those of this hold, always in the same order. The mode leaves the live sync
-- alone, which only refers to stations, and waits for an owner who changes one.
create function private.lock_stations(p_station_ids text[], p_hold_key uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  perform 1 from public.stations s
  where s.id = any (p_station_ids)
     or s.id in (select o.station_id from public.station_occupancy o where o.hold_key = p_hold_key)
  order by s.id
  for no key update of s;
end;
$$;

-- Each station once, in one order. Throws on a missing one: that is a mistake of the caller.
create function private.clean_station_ids(p_station_ids text[])
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
begin
  if array_position(p_station_ids, null) is not null then
    raise exception 'a station id is null' using errcode = 'null_value_not_allowed';
  end if;
  return array(select distinct id collate "C" from unnest(p_station_ids) as id order by 1);
end;
$$;

create function private.require_key(p_key uuid, p_name text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_key is null then
    raise exception '% is null', p_name using errcode = 'null_value_not_allowed';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Holding. `p_at` is for tests; the server's functions leave it out, and the clock is then read after
-- the locks, because waiting for them takes time.
-- ---------------------------------------------------------------------------
create function private.hold_stations(
  p_hold_key uuid, p_station_ids text[], p_starts_at timestamptz, p_ends_at timestamptz,
  p_at timestamptz default null
)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  ids constant text[] := private.clean_station_ids(p_station_ids);
  rules public.settings;
  now_at timestamptz;
  ends_hold timestamptz;
  refused jsonb;
begin
  perform private.require_key(p_hold_key, 'the hold key');
  select * into strict rules from public.settings;
  if not rules.booking_enabled then return private.refusal('booking_off'); end if;
  if cardinality(ids) = 0 then return private.refusal('no_stations'); end if;
  if cardinality(ids) > rules.max_stations_per_booking then
    return private.refusal('too_many_stations');
  end if;

  perform private.lock_key('hold', p_hold_key::text);
  perform private.lock_stations(ids, p_hold_key);
  now_at := coalesce(p_at, clock_timestamp());

  refused := private.choice_refusal(now_at, ids, p_starts_at, p_ends_at, p_hold_key);
  if refused is not null then return refused; end if;

  ends_hold := now_at + rules.hold_minutes * interval '1 minute';
  begin
    delete from public.station_occupancy o
    where o.hold_key = p_hold_key
       or (o.kind = 'hold' and o.station_id = any (ids) and o.expires_at <= now_at);
    insert into public.station_occupancy (station_id, during, kind, hold_key, expires_at)
    select id, tstzrange(p_starts_at, p_ends_at), 'hold', p_hold_key, ends_hold
    from unnest(ids) as id;
  exception when exclusion_violation then
    -- Somebody wrote without taking the locks. The old hold is back.
    return private.refusal('station_taken', ids);
  end;
  return jsonb_build_object('ok', true, 'expires_at', ends_hold);
end;
$$;

-- ---------------------------------------------------------------------------
-- Booking
-- ---------------------------------------------------------------------------
create function private.booking_answer(p_booking public.bookings)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'ok', true,
    'id', p_booking.id,
    'code', p_booking.code,
    'status', p_booking.status,
    'starts_at', p_booking.starts_at,
    'ends_at', p_booking.ends_at
  );
$$;

-- Six of 32 characters, without I, O, 0 and 1. A UUID's first six bytes come from Postgres' strong
-- random source, and 32 divides 256, so every code is as likely as the next.
create function private.new_booking_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(
    substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(random.bytes, n) & 31), 1), ''
  )
  from (select uuid_send(gen_random_uuid()) as bytes) as random cross join generate_series(0, 5) as n;
$$;

create function private.book_stations(
  p_idempotency_key uuid, p_station_ids text[], p_starts_at timestamptz, p_ends_at timestamptz,
  p_customer_name text, p_customer_phone text, p_profile_id uuid, p_controllers integer,
  p_hold_key uuid, p_at timestamptz default null
)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  ids constant text[] := private.clean_station_ids(p_station_ids);
  customer constant text := btrim(p_customer_name);
  -- Numbers and not times, which would be written in the time zone of whoever is connected.
  request constant text := encode(sha256(convert_to(jsonb_build_array(
    ids, extract(epoch from p_starts_at), extract(epoch from p_ends_at), customer, p_customer_phone,
    p_profile_id, p_controllers
  )::text, 'UTF8')), 'hex');
  rules public.settings;
  now_at timestamptz;
  profiles uuid[];
  phones text[];
  who text;
  is_ps5 boolean;
  ids_taken text[];
  refused jsonb;
  booking public.bookings;
begin
  perform private.require_key(p_idempotency_key, 'the idempotency key');

  -- The second of two equal requests waits here, and then finds the first one's booking.
  perform private.lock_key('request', p_idempotency_key::text);
  select * into booking from public.bookings b where b.idempotency_key = p_idempotency_key;
  if found then
    if booking.request_hash is distinct from request then return private.refusal('key_reused'); end if;
    return private.booking_answer(booking);
  end if;

  select * into strict rules from public.settings;
  if not rules.booking_enabled then return private.refusal('booking_off'); end if;
  if cardinality(ids) = 0 then return private.refusal('no_stations'); end if;
  if cardinality(ids) > rules.max_stations_per_booking then
    return private.refusal('too_many_stations');
  end if;
  if coalesce(customer, '') = '' or char_length(customer) > 100
     or coalesce(p_customer_phone, '') !~ '^\+[1-9][0-9]{6,14}$' then
    return private.refusal('invalid_customer');
  end if;
  if p_profile_id is not null and not exists (
    select from public.profiles p where p.id = p_profile_id and p.deleted_at is null
  ) then
    return private.refusal('unknown_profile');
  end if;

  if p_hold_key is not null then perform private.lock_key('hold', p_hold_key::text); end if;

  -- One customer's bookings take turns, or two at the same moment would both be the last allowed.
  -- A customer is the account, the phone, the account of that phone and the phone of that account.
  select coalesce(array_agg(p.id), '{}'),
         array_append(array_remove(array_agg(p.phone_e164), null), p_customer_phone)
  into profiles, phones
  from public.profiles p where p.id = p_profile_id or p.phone_e164 = p_customer_phone;
  for who in
    select each.who from (select unnest(phones) as who union select unnest(profiles)::text) as each
    -- By what is really locked: two texts can have one hash.
    order by hashtext(each.who)
  loop
    perform private.lock_key('customer', who);
  end loop;

  perform private.lock_stations(ids, p_hold_key);
  now_at := coalesce(p_at, clock_timestamp());

  if exists (
    select from public.profiles p where p.id = any (profiles) and p.booking_paused_until > now_at
  ) then
    return private.refusal('customer_paused');
  end if;
  if (
    select count(*) from public.bookings b
    where b.status in ('pending_sync', 'confirmed', 'checked_in') and b.ends_at > now_at
      and (b.profile_id = any (profiles) or b.customer_phone = any (phones))
  ) >= rules.max_active_bookings then
    return private.refusal('too_many_bookings');
  end if;

  refused := private.choice_refusal(now_at, ids, p_starts_at, p_ends_at, p_hold_key);
  if refused is not null then return refused; end if;

  -- Only one kind of device is left, and every station exists.
  select bool_and(s.device = 'ps5') into is_ps5 from public.stations s where s.id = any (ids);
  if is_ps5 <> (p_controllers is not null) or p_controllers not between 1 and 4 then
    return private.refusal('controllers_not_allowed');
  end if;

  begin
    delete from public.station_occupancy o
    where o.hold_key = p_hold_key
       or (o.kind = 'hold' and o.station_id = any (ids) and o.expires_at <= now_at);

    -- Until the code is one that nobody has.
    loop
      insert into public.bookings (
        code, profile_id, customer_name, customer_phone, device, station_ids, starts_at, ends_at,
        controllers, whole_room_zone_id, idempotency_key, request_hash
      )
      select
        private.new_booking_code(), p_profile_id, customer, p_customer_phone, s.device, ids,
        p_starts_at, p_ends_at, p_controllers,
        (select z.id from public.zones z
         where z.whole_room and ids = array(
           select seat.id collate "C" from public.stations seat where seat.zone_id = z.id order by 1
         )),
        p_idempotency_key, request
      from public.stations s where s.id = ids[1]
      on conflict (code) do nothing
      returning * into booking;
      exit when found;
    end loop;

    insert into public.station_occupancy (station_id, during, kind, booking_id, created_by)
    select id, tstzrange(p_starts_at, p_ends_at), 'booking', booking.id, p_profile_id
    from unnest(ids) as id;
  exception when exclusion_violation then
    -- Somebody wrote without taking the locks. Nothing of the above is left.
    select coalesce(array_agg(r.station_id order by r.station_id collate "C"), ids) into ids_taken
    from private.station_refusals(now_at, ids, p_starts_at, p_ends_at, p_hold_key) r;
    return private.refusal('station_taken', ids_taken);
  end;
  return private.booking_answer(booking);
end;
$$;

-- ---------------------------------------------------------------------------
-- Cancelling. A customer without `p_actor` has shown in another way that the booking is theirs: by
-- its code. With one, the booking must belong to that account, or have been made without signing in
-- with the phone number that the account has verified.
-- ---------------------------------------------------------------------------
create function private.cancel_booking(
  p_booking_id uuid, p_by text, p_actor uuid, p_reason text, p_at timestamptz default null
)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  rules public.settings;
  now_at timestamptz;
  booking public.bookings;
begin
  if p_by is null or p_by not in ('customer', 'staff') then
    raise exception 'p_by is customer or staff' using errcode = 'invalid_parameter_value';
  end if;
  if p_by = 'staff' and p_actor is not null and not exists (
    select from public.profiles p
    where p.id = p_actor and p.role in ('staff', 'owner') and p.deleted_at is null
  ) then
    return private.refusal('not_allowed');
  end if;

  select * into booking from public.bookings b where b.id = p_booking_id for no key update;
  if not found then return private.refusal('not_found'); end if;
  if p_by = 'customer' and p_actor is not null and not exists (
    select from public.profiles p
    where p.id = p_actor and p.deleted_at is null
      and (booking.profile_id = p.id
           or (booking.profile_id is null and p.phone_verified_at is not null
               and p.phone_e164 = booking.customer_phone))
  ) then
    return private.refusal('not_found');
  end if;

  if booking.status = 'cancelled' then return private.booking_answer(booking); end if;

  select * into strict rules from public.settings;
  now_at := coalesce(p_at, clock_timestamp());
  if booking.status not in ('pending_sync', 'confirmed', 'checked_in')
     or (booking.status = 'checked_in' and p_by = 'customer')
     or booking.ends_at <= now_at then
    return private.refusal('not_cancellable');
  end if;
  if p_by = 'customer'
     and now_at > booking.starts_at - rules.cancel_cutoff_minutes * interval '1 minute' then
    return private.refusal('too_late');
  end if;

  delete from public.station_occupancy o where o.booking_id = booking.id;
  update public.bookings b
  set status = 'cancelled', cancelled_at = now_at, cancelled_by = p_by::public.booking_canceller,
      cancelled_by_id = p_actor, cancel_reason = nullif(left(btrim(p_reason), 500), '')
  where b.id = booking.id
  returning * into booking;
  return private.booking_answer(booking);
end;
$$;

-- ---------------------------------------------------------------------------
-- What our server calls, and nobody else
-- ---------------------------------------------------------------------------
create function public.book_stations(
  p_idempotency_key uuid,
  p_station_ids text[],
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_customer_name text,
  p_customer_phone text,
  p_profile_id uuid default null,
  p_controllers integer default null,
  p_hold_key uuid default null
)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select private.book_stations(
    p_idempotency_key, p_station_ids, p_starts_at, p_ends_at, p_customer_name, p_customer_phone,
    p_profile_id, p_controllers, p_hold_key
  );
$$;

-- One hold for each key: a new one takes the place of the old one, which stays if it is refused.
create function public.hold_stations(
  p_hold_key uuid,
  p_station_ids text[],
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select private.hold_stations(p_hold_key, p_station_ids, p_starts_at, p_ends_at);
$$;

create function public.cancel_booking(
  p_booking_id uuid,
  p_by text,
  p_actor uuid default null,
  p_reason text default null
)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select private.cancel_booking(p_booking_id, p_by, p_actor, p_reason);
$$;

-- For the tick: an expired hold blocks nobody, but the map shows it until its row is gone. It waits
-- for nobody, so it can't take part in a deadlock; what is locked now goes with a later tick.
create function public.delete_expired_holds()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  now_at constant timestamptz := clock_timestamp();
  deleted integer;
begin
  delete from public.station_occupancy
  where id in (
    select o.id from public.station_occupancy o where o.expires_at <= now_at
    for update skip locked
  );
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

grant execute on function
  public.book_stations(
    uuid, text[], timestamptz, timestamptz, text, text, uuid, integer, uuid
  ),
  public.hold_stations(uuid, text[], timestamptz, timestamptz),
  public.cancel_booking(uuid, text, uuid, text),
  public.delete_expired_holds()
to service_role;
