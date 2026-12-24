-- T-027 · Our bookings reach ggLeap exactly once, and what staff change in ggLeap reaches us.
--
-- `ggleap_outbox` holds what must still be written to ggLeap. A trigger on `bookings` fills it, so the
-- order to send is saved together with the booking or not at all. Whoever sends takes the order with
-- `claim_outbox` and reports with `settle_outbox`. `save_booking_sync` takes over what ggLeap says.
--
-- Locks, after those at the top of 0007_bookings.sql: the bookings by id, then the rows of the outbox.
-- `claim_outbox` locks rows of the outbox only and waits for nobody.

create type public.outbox_op as enum ('create_booking', 'delete_booking');
create type public.outbox_status as enum (
  'queued',
  'sending',  -- claimed by one sender, until `claimed_until`
  'done',
  'failed',   -- ggLeap has no room for it, or the retries ran out
  'dead'      -- ggLeap does not take it at all: a person must look
);
create type public.sync_conflict_kind as enum (
  'moved_onto_taken',   -- staff moved our booking onto a seat or time that is taken here
  'made_onto_taken',    -- a booking made in ggLeap is on a seat that is taken here
  'device_not_linked'   -- staff moved our booking to a device that no station is linked to
);

alter table public.bookings
  -- When we knew that ggLeap has it. An older answer of ggLeap says nothing about it.
  add column confirmed_at timestamptz,
  -- The first of the answers in a row that did not list it, and how many those are.
  add column ggleap_missing_since timestamptz,
  add column ggleap_misses smallint not null default 0;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.ggleap_outbox (
  id                uuid primary key default gen_random_uuid(),
  op                public.outbox_op not null,
  -- The booking's id, or the ggLeap id of a booking that is there once too often.
  idempotency_key   uuid not null,
  status            public.outbox_status not null default 'queued',
  payload           jsonb not null default '{}',
  -- Calls that never left, because a limit was reached, are not counted.
  attempts          integer not null default 0 check (attempts >= 0),
  next_attempt_at   timestamptz not null,
  first_attempt_at  timestamptz,
  last_attempt_at   timestamptz,
  -- When a creation without a certain answer is given up.
  give_up_at        timestamptz,
  last_error        text check (char_length(last_error) <= 500),
  claim             uuid,
  claimed_until     timestamptz,
  finished_at       timestamptz,
  booking_id        uuid not null references public.bookings (id) on delete cascade,
  profile_id        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint ggleap_outbox_once unique (op, idempotency_key),
  constraint only_a_sender_has_a_claim check (
    (claim is not null) = (status = 'sending') and (claimed_until is not null) = (status = 'sending')
  )
);
comment on column public.ggleap_outbox.payload is
  'The reason of a deletion, and the stations that were taken. Never a name, a phone or a password.';

create index ggleap_outbox_due_idx on public.ggleap_outbox (next_attempt_at)
  where status in ('queued', 'sending');
create index ggleap_outbox_booking_id_idx on public.ggleap_outbox (booking_id);
create index ggleap_outbox_profile_id_idx on public.ggleap_outbox (profile_id)
  where profile_id is not null;

-- What ggLeap last said about each booking. Nobody edits these rows.
create table public.gg_bookings (
  uuid          uuid primary key,
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  device_uuids  uuid[] not null,
  user_uuid     uuid,
  state         text not null check (state in ('live', 'finished', 'deleted')),
  metadata      jsonb not null default '{}',
  raw           jsonb not null,
  booking_id    uuid references public.bookings (id) on delete set null,
  synced_at     timestamptz not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on column public.gg_bookings.raw is 'Chosen fields for support. No names of people.';
create index gg_bookings_booking_id_idx on public.gg_bookings (booking_id)
  where booking_id is not null;
create index gg_bookings_starts_at_idx on public.gg_bookings (starts_at);

create table public.sync_conflicts (
  id               uuid primary key default gen_random_uuid(),
  kind             public.sync_conflict_kind not null,
  station_id       text references public.stations (id),
  -- The booking in the way. Empty when it is a block of the staff.
  booking_id       uuid references public.bookings (id) on delete cascade,
  gg_booking_uuid  uuid not null,
  detail           jsonb not null default '{}',
  resolved_at      timestamptz,
  -- Empty when it went away by itself.
  resolved_by      uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index sync_conflicts_open_once on public.sync_conflicts
  (kind, gg_booking_uuid, station_id) nulls not distinct where resolved_at is null;
create index sync_conflicts_gg_booking_uuid_idx on public.sync_conflicts (gg_booking_uuid);
create index sync_conflicts_booking_id_idx on public.sync_conflicts (booking_id)
  where booking_id is not null;
create index sync_conflicts_station_id_idx on public.sync_conflicts (station_id)
  where station_id is not null;
create index sync_conflicts_resolved_by_idx on public.sync_conflicts (resolved_by)
  where resolved_by is not null;

-- When ggLeap's bookings were last read: today and tomorrow, and some of the days after. Those take
-- turns, and `far_next` is the first day of the next turn.
create table private.booking_sync (
  id        smallint primary key default 1 check (id = 1),
  near_at   timestamptz,
  far_at    timestamptz,
  far_next  date
);
insert into private.booking_sync default values;

-- Scratch paper of `save_booking_sync`: the seats that bookings go to. Empty between two runs.
create table private.booking_targets (
  booking_id  uuid not null,
  station_id  text not null,
  during      tstzrange not null,
  ours        boolean not null,
  -- It has this seat at this time already.
  in_place    boolean not null,
  primary key (booking_id, station_id)
);

create trigger set_updated_at before update on public.ggleap_outbox
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.gg_bookings
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.sync_conflicts
  for each row execute function private.set_updated_at();

alter table public.ggleap_outbox enable row level security;
alter table public.gg_bookings enable row level security;
alter table public.sync_conflicts enable row level security;
alter table private.booking_sync enable row level security;
alter table private.booking_targets enable row level security;

create policy "Staff read" on public.ggleap_outbox for select to authenticated
  using ((select private.is_staff()));
create policy "Staff read" on public.gg_bookings for select to authenticated
  using ((select private.is_staff()));
create policy "Staff read" on public.sync_conflicts for select to authenticated
  using ((select private.is_staff()));
grant select on public.ggleap_outbox, public.gg_bookings, public.sync_conflicts
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Filling the outbox
-- ---------------------------------------------------------------------------

-- Orders ggLeap's copy to be deleted: `p_uuid`, or the one this booking has. A finished order starts
-- again, unless it finished after `p_due`: then whoever asks has an old answer of ggLeap.
create function private.queue_delete(
  p_booking public.bookings, p_uuid uuid, p_reason text, p_due timestamptz
)
returns void
language sql
volatile
set search_path = ''
as $$
  insert into public.ggleap_outbox as o
    (op, idempotency_key, booking_id, profile_id, next_attempt_at, payload)
  values (
    'delete_booking', coalesce(p_uuid, p_booking.id), p_booking.id, p_booking.profile_id, p_due,
    jsonb_strip_nulls(jsonb_build_object('reason', p_reason, 'ggleap_booking_uuid', p_uuid))
  )
  on conflict (op, idempotency_key) do update
  set status = 'queued', attempts = 0, next_attempt_at = excluded.next_attempt_at,
      first_attempt_at = null, finished_at = null, last_error = null
  where o.status in ('done', 'failed') and o.finished_at < excluded.next_attempt_at;
$$;

create function private.queue_for_ggleap()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  now_at constant timestamptz := clock_timestamp();
begin
  if tg_op = 'INSERT' then
    -- Later, so that the server that made the booking can send it at once, while the customer waits.
    insert into public.ggleap_outbox
      (op, idempotency_key, booking_id, profile_id, next_attempt_at)
    values ('create_booking', new.id, new.id, new.profile_id, now_at + interval '10 seconds');
    return null;
  end if;

  update public.ggleap_outbox o
  set status = 'done', finished_at = now_at, last_error = 'Cancelled before it was sent'
  where o.booking_id = new.id and o.op = 'create_booking' and o.status = 'queued' and o.attempts = 0;
  if found and new.ggleap_booking_uuid is null then return null; end if;

  -- A try may have landed without our knowing, or is on its way. No more tries, and then delete.
  update public.ggleap_outbox o
  set status = 'done', finished_at = now_at, last_error = 'Cancelled between two tries'
  where o.booking_id = new.id and o.op = 'create_booking' and o.status = 'queued';
  perform private.queue_delete(
    new, null, case new.status when 'no_show' then 'NoShow' else 'Canceled' end, now_at
  );
  return null;
end;
$$;

create trigger queue_create after insert on public.bookings
  for each row when (new.status = 'pending_sync')
  execute function private.queue_for_ggleap();
create trigger queue_delete after update of status on public.bookings
  for each row when (
    new.status in ('cancelled', 'no_show') and old.status not in ('cancelled', 'no_show', 'failed')
    and new.cancelled_by is distinct from 'ggleap'
  )
  execute function private.queue_for_ggleap();

-- ---------------------------------------------------------------------------
-- What a booking becomes. The callers hold the lock on the booking.
-- ---------------------------------------------------------------------------

-- Over for us, so it must not be in ggLeap either.
create function private.is_unwanted(p_booking public.bookings)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_booking.status in ('failed', 'no_show')
    or (p_booking.status = 'cancelled' and p_booking.cancelled_by <> 'ggleap');
$$;

-- ggLeap has this booking as `p_uuid`. True to call again, by whoever hears of it first.
create function private.adopt_booking(p_id uuid, p_uuid uuid, p_at timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  booking public.bookings;
begin
  update public.bookings b
  set ggleap_booking_uuid = coalesce(b.ggleap_booking_uuid, p_uuid),
      status = case b.status when 'pending_sync' then 'confirmed' else b.status end,
      confirmed_at = coalesce(b.confirmed_at, p_at)
  where b.id = p_id
  returning * into strict booking;

  update public.ggleap_outbox o
  set status = 'done', finished_at = p_at, last_error = null
  where o.booking_id = p_id and o.op = 'create_booking' and o.status = 'queued';

  if booking.ggleap_booking_uuid <> p_uuid then
    -- Two tries landed. The other one is ours.
    perform private.queue_delete(booking, p_uuid, 'Other', p_at);
  elsif private.is_unwanted(booking) then
    perform private.queue_delete(booking, null, 'Canceled', p_at);
  end if;
end;
$$;

-- Staff ended it in ggLeap. Somebody who was there has played; everybody else was cancelled.
create function private.end_by_ggleap(p_id uuid, p_finished boolean, p_at timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  delete from public.station_occupancy o where o.booking_id = p_id;
  update public.bookings b set status = 'completed', ggleap_missing_since = null, ggleap_misses = 0
  where b.id = p_id
    and (b.status = 'checked_in' or (p_finished and b.status in ('pending_sync', 'confirmed')));
  if found then return; end if;
  update public.bookings b
  set status = 'cancelled', cancelled_at = p_at, cancelled_by = 'ggleap',
      ggleap_missing_since = null, ggleap_misses = 0
  where b.id = p_id and b.status in ('pending_sync', 'confirmed');
end;
$$;

-- ---------------------------------------------------------------------------
-- Sending
-- ---------------------------------------------------------------------------

-- What the customer hears: the booking's status, and the stations that ggLeap did not give.
create function private.sending_outcome(p_booking_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'status', b.status,
    'stations', coalesce(
      (select o.payload -> 'stations' from public.ggleap_outbox o
       where o.op = 'create_booking' and o.booking_id = b.id), '[]')
  )
  from public.bookings b where b.id = p_booking_id;
$$;

-- Takes up to `p_limit` orders that are due, for one sender alone. With `p_booking_id` only the
-- creation of that booking, which need not be due when it was never tried. A sender that is not heard
-- of for 45 seconds is gone; it must have ended its calls long before that.
create function public.claim_outbox(
  p_limit integer, p_booking_id uuid default null, p_at timestamptz default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  now_at constant timestamptz := coalesce(p_at, clock_timestamp());
  tasks jsonb;
begin
  if not (select s.sync_enabled from public.settings s) then return '[]'; end if;

  with due as (
    select o.id from public.ggleap_outbox o
    where o.status in ('queued', 'sending')
      and case o.status when 'sending' then o.claimed_until <= now_at
          else o.next_attempt_at <= now_at or (p_booking_id is not null and o.attempts = 0) end
      and (p_booking_id is null or (o.booking_id = p_booking_id and o.op = 'create_booking'))
      -- A deletion waits for a creation that is on its way.
      and not (o.op = 'delete_booking' and exists (
        select from public.ggleap_outbox c
        where c.booking_id = o.booking_id and c.op = 'create_booking' and c.status = 'sending'
          and c.claimed_until > now_at
      ))
    order by o.next_attempt_at, o.id
    limit p_limit
    for update skip locked
  ),
  claimed as (
    update public.ggleap_outbox o
    set status = 'sending', attempts = o.attempts + 1, claim = gen_random_uuid(),
        claimed_until = now_at + interval '45 seconds', last_attempt_at = now_at,
        first_attempt_at = coalesce(o.first_attempt_at, now_at),
        -- Half an hour. When nobody came for it in time, that time was lost for looking and trying.
        give_up_at = greatest(
          coalesce(o.give_up_at, now_at + interval '30 minutes'),
          case when case o.status when 'sending' then o.claimed_until else o.next_attempt_at end
                    < now_at - interval '5 minutes' then now_at + interval '10 minutes' end
        )
    from due where o.id = due.id
    returning o.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'claim', c.claim,
    'at', now_at,
    'op', c.op,
    'reason', c.payload ->> 'reason',
    -- The first try and five more. After that, or once it has begun, only a last look.
    'look_first', c.attempts > 1,
    'look_only', c.attempts > 6 or b.starts_at <= now_at,
    'ggleap_booking_uuid', coalesce((c.payload ->> 'ggleap_booking_uuid')::uuid, b.ggleap_booking_uuid),
    'code', b.code,
    'starts_at', b.starts_at,
    'ends_at', b.ends_at,
    'customer_name', b.customer_name,
    'customer_phone', b.customer_phone,
    'controllers', b.controllers,
    'whole_room', b.whole_room_zone_id is not null,
    'ggleap_user_uuid', (
      select p.ggleap_user_uuid from public.profiles p
      where p.id = b.profile_id and p.deleted_at is null
    ),
    'devices', (
      select jsonb_agg(jsonb_build_object(
        'station', s.id, 'kind', s.device, 'uuid', s.ggleap_device_uuid
      ) order by s.id collate "C") from public.stations s where s.id = any (b.station_ids)
    )
  ) order by c.next_attempt_at, c.id), '[]')
  into tasks
  from claimed c join public.bookings b on b.id = c.booking_id;
  return tasks;
end;
$$;

-- Writes how a try went, and says what became of the booking. `p_result` is one of
--   {kind: landed, uuid}     ggLeap has the booking
--   {kind: gone, uuid}       it was there, and staff ended it already
--   {kind: refused, clashes} a device is taken, by these bookings: [{uuid, codes, devices}]
--   {kind: invalid, stations} ggLeap will never take it
--   {kind: absent}           ggLeap does not have it
--   {kind: deleted}
--   {kind: retry, not_sent, retry_at} it is not known, or nothing was sent
-- each with an `error` for staff.
create function public.settle_outbox(
  p_id uuid, p_claim uuid, p_result jsonb, p_at timestamptz default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Seconds after the first try and the four after it. Then a last look.
  waits constant integer[] := '{5, 15, 45, 120, 300}';
  result constant text := p_result ->> 'kind';
  not_sent constant boolean := coalesce((p_result ->> 'not_sent')::boolean, false);
  task public.ggleap_outbox;
  booking public.bookings;
  now_at timestamptz;
  tries integer;
  next_at timestamptz;
  next_status public.outbox_status;
  taken text[] := '{}';
  only_unwanted boolean := false;
begin
  if result is null or result not in
     ('landed', 'gone', 'refused', 'invalid', 'absent', 'deleted', 'retry') then
    raise exception 'unknown result' using errcode = 'invalid_parameter_value';
  end if;
  select b.* into booking from public.bookings b
  where b.id = (select o.booking_id from public.ggleap_outbox o where o.id = p_id)
  for no key update;
  select * into task from public.ggleap_outbox o where o.id = p_id for update;
  if booking.id is null or task.id is null then return null; end if;
  now_at := coalesce(p_at, clock_timestamp());

  -- This is so whether or not the claim is still ours.
  if task.op = 'create_booking' and result in ('landed', 'gone') then
    perform private.adopt_booking(booking.id, (p_result ->> 'uuid')::uuid, now_at);
    if result = 'gone' then perform private.end_by_ggleap(booking.id, false, now_at); end if;
    update public.ggleap_outbox o
    set status = 'done', finished_at = now_at, claim = null, claimed_until = null, last_error = null
    where o.id = p_id and o.status = 'sending';
    return private.sending_outcome(booking.id);
  end if;
  if task.status <> 'sending' or task.claim is distinct from p_claim then
    return private.sending_outcome(booking.id);
  end if;

  if task.op = 'create_booking' and result = 'refused' then
    -- A booking that we are about to delete there is no reason to refuse a customer.
    with clash as (
      select c.devices, exists (
        select from public.bookings b
        where (b.ggleap_booking_uuid = c.uuid or b.code = any (c.codes))
          and b.id <> booking.id and private.is_unwanted(b)
      ) as unwanted
      from jsonb_to_recordset(coalesce(p_result -> 'clashes', '[]'))
        as c (uuid uuid, codes text[], devices uuid[])
    )
    select coalesce(bool_and(c.unwanted), false),
           array(select s.id from public.stations s
                 where s.id = any (booking.station_ids) and exists (
                   select from clash each
                   where not each.unwanted and s.ggleap_device_uuid = any (each.devices))
                 order by s.id collate "C")
    into only_unwanted, taken
    from clash c;
    if cardinality(taken) = 0 then taken := booking.station_ids; end if;
  elsif result = 'invalid' then
    taken := array(select jsonb_array_elements_text(coalesce(p_result -> 'stations', '[]')));
  end if;

  tries := task.attempts - not_sent::integer;
  if task.op = 'create_booking' then
    if booking.status <> 'pending_sync' then
      -- Cancelled meanwhile, and the deletion looks for it; or the sync found it.
      next_status := 'done';
    elsif result = 'invalid' then
      next_status := 'dead';
    elsif result = 'absent' or (result = 'refused' and not only_unwanted) then
      next_status := 'failed';
    elsif now_at >= task.give_up_at and (not_sent or tries > 6) then
      -- Still nothing certain. The customer must hear something.
      next_status := 'failed';
    else
      next_status := 'queued';
      next_at := now_at + make_interval(secs => case
        when tries < 1 then waits[1] when tries <= 5 then waits[tries] else 60 end);
      next_at := least(
        greatest(next_at, (p_result ->> 'retry_at')::timestamptz),
        greatest(next_at, task.give_up_at)
      );
    end if;
  elsif result = 'deleted' then
    next_status := 'done';
  elsif result = 'invalid' then
    next_status := 'dead';
  elsif result = 'absent' then
    -- A create that got no answer can still land, so look again when it had its time.
    select c.last_attempt_at + interval '1 minute' into next_at from public.ggleap_outbox c
    where c.op = 'create_booking' and c.booking_id = booking.id
      and c.last_attempt_at + interval '1 minute' > now_at;
    next_status := case when next_at is null then 'done' else 'queued' end;
  elsif booking.ends_at <= now_at then
    next_status := 'failed';
  else
    next_status := 'queued';
    next_at := greatest(
      now_at + make_interval(secs => waits[least(greatest(tries, 1), 5)]),
      (p_result ->> 'retry_at')::timestamptz
    );
  end if;

  update public.ggleap_outbox o
  set status = next_status, attempts = tries, claim = null, claimed_until = null,
      next_attempt_at = coalesce(next_at, o.next_attempt_at),
      finished_at = case when next_status <> 'queued' then now_at end,
      last_error = left(p_result ->> 'error', 500),
      payload = case when next_status in ('failed', 'dead') and task.op = 'create_booking'
                then o.payload || jsonb_build_object('stations', taken) else o.payload end
  where o.id = p_id;

  if task.op = 'create_booking' and next_status in ('failed', 'dead') then
    delete from public.station_occupancy o where o.booking_id = booking.id;
    update public.bookings b set status = 'failed' where b.id = booking.id returning * into booking;
    -- A try that got no answer may still land.
    if tries > 1 or result = 'retry' then
      perform private.queue_delete(booking, null, 'Other', now_at + interval '1 minute');
    end if;
  end if;
  return private.sending_outcome(booking.id);
end;
$$;

create function public.booking_outcome(p_booking_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.sending_outcome(p_booking_id);
$$;

-- ---------------------------------------------------------------------------
-- Taking over what ggLeap says (section 5.7 of the plan, rules 1 to 4)
-- ---------------------------------------------------------------------------

-- Everything the job needs to decide what to ask ggLeap, in one trip.
create function public.booking_sync_context(p_at timestamptz)
returns table (
  sync_enabled boolean,
  utc_offset_minutes integer,
  hours jsonb,
  closures text[],
  horizon_days integer,
  near_at timestamptz,
  far_at timestamptz,
  far_next text,
  outbox_waits boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.sync_enabled, c.utc_offset_minutes, c.hours, c.closures, s.booking_horizon_days,
         b.near_at, b.far_at, b.far_next::text,
         exists (
           select from public.ggleap_outbox o
           where o.status = 'sending'
              or (o.status = 'queued' and o.next_attempt_at <= p_at + interval '1 minute')
         )
  from public.live_sync_context(p_at) c
  cross join public.settings s cross join private.booking_sync b;
$$;

-- Rules 1 and 3: puts these bookings where ggLeap has them, and writes down what does not fit. The
-- caller holds the locks on all stations and on the bookings.
--
-- Bookings that change places with each other must all let go of their seats first. So: collect where
-- they go, strike out what is taken by somebody who stays, and move the rest together. A booking of
-- ours moves whole or stays. One made in ggLeap takes the seats it can, because there it has them.
create function private.place_bookings(p_bookings uuid[], p_at timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  moving uuid[];
  clash record;
  found_conflicts jsonb := '[]';
begin
  -- Supabase refuses a deletion without a condition on the connections of the Data API.
  delete from private.booking_targets t where t.booking_id is not null;
  insert into private.booking_targets (booking_id, station_id, during, ours, in_place)
  select b.id, s.id, tstzrange(g.starts_at, g.ends_at), b.source <> 'ggleap',
    exists (
      select from public.station_occupancy o
      where o.booking_id = b.id and o.station_id = s.id
        and o.during = tstzrange(g.starts_at, g.ends_at)
    )
  from public.bookings b
  join public.gg_bookings g on g.uuid = b.ggleap_booking_uuid
  join public.stations s on s.ggleap_device_uuid = any (g.device_uuids)
  where b.id = any (p_bookings);

  -- Ours on a device that we don't know: it stays here, and somebody must look.
  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', 'device_not_linked', 'uuid', g.uuid, 'booking', b.id,
    'detail', jsonb_build_object('starts_at', g.starts_at, 'ends_at', g.ends_at)
  )), '[]')
  into found_conflicts
  from public.bookings b join public.gg_bookings g on g.uuid = b.ggleap_booking_uuid
  where b.id = any (p_bookings) and b.source <> 'ggleap'
    and (select count(*) from private.booking_targets t where t.booking_id = b.id)
        < cardinality(g.device_uuids);
  delete from private.booking_targets t
  using jsonb_to_recordset(found_conflicts) as c (booking uuid) where t.booking_id = c.booking;

  -- Made in ggLeap and no longer on any seat of ours.
  perform private.end_by_ggleap(b.id, false, p_at)
  from public.bookings b
  where b.id = any (p_bookings) and b.source = 'ggleap' and b.status <> 'cancelled'
    and not exists (select from private.booking_targets t where t.booking_id = b.id);

  moving := array(select distinct t.booking_id from private.booking_targets t);

  loop
    -- One at a time: whoever stays may be in the way of the next, and whoever goes no longer is.
    select t.booking_id, t.station_id, t.ours, t.during, o.booking_id as other into clash
    from private.booking_targets t
    join public.station_occupancy o on o.station_id = t.station_id and o.during && t.during
    where o.kind <> 'hold' and (o.booking_id is null or o.booking_id <> all (moving))
    order by t.booking_id, t.station_id collate "C", o.during
    limit 1;
    if not found then
      -- Two of them want one seat. First the one that has it, then ours.
      select t.booking_id, t.station_id, t.ours, t.during, x.booking_id as other into clash
      from private.booking_targets t
      join private.booking_targets x on x.station_id = t.station_id and x.during && t.during
        and (not x.in_place, not x.ours, x.booking_id) < (not t.in_place, not t.ours, t.booking_id)
      order by t.in_place, t.ours, t.booking_id desc, t.station_id collate "C"
      limit 1;
      exit when not found;
    end if;

    found_conflicts := found_conflicts || jsonb_build_object(
      'kind', case when clash.ours then 'moved_onto_taken' else 'made_onto_taken' end,
      'uuid', (select b.ggleap_booking_uuid from public.bookings b where b.id = clash.booking_id),
      'station', clash.station_id, 'booking', clash.other,
      'detail', jsonb_build_object(
        'starts_at', lower(clash.during), 'ends_at', upper(clash.during)
      )
    );
    if clash.ours then
      moving := array_remove(moving, clash.booking_id);
      delete from private.booking_targets t where t.booking_id = clash.booking_id;
    else
      delete from private.booking_targets t
      where t.booking_id = clash.booking_id and t.station_id = clash.station_id;
    end if;
  end loop;

  -- Only what changes: every row here is sent to every open map.
  delete from public.station_occupancy o
  where o.booking_id = any (moving) and not exists (
    select from private.booking_targets t
    where t.booking_id = o.booking_id and t.station_id = o.station_id and t.during = o.during
  );
  delete from public.station_occupancy o using private.booking_targets t
  where o.kind = 'hold' and o.station_id = t.station_id and o.during && t.during;
  insert into public.station_occupancy (station_id, during, kind, booking_id)
  select t.station_id, t.during, 'booking', t.booking_id
  from private.booking_targets t
  where not exists (
    select from public.station_occupancy o
    where o.booking_id = t.booking_id and o.station_id = t.station_id and o.during = t.during
  );

  with place as (
    select b.id, g.starts_at, g.ends_at, s.ids, s.device,
      (select z.id from public.zones z
       where z.whole_room and s.ids = array(
         select seat.id collate "C" from public.stations seat where seat.zone_id = z.id order by 1
       )) as room
    from public.bookings b
    join public.gg_bookings g on g.uuid = b.ggleap_booking_uuid
    cross join lateral (
      select array_agg(st.id collate "C" order by st.id collate "C") as ids, min(st.device) as device
      from public.stations st where st.ggleap_device_uuid = any (g.device_uuids)
    ) s
    where b.id = any (moving)
  )
  update public.bookings b
  set starts_at = p.starts_at, ends_at = p.ends_at, station_ids = p.ids, device = p.device,
      controllers = case when p.device = 'ps5' and b.source <> 'ggleap'
                    then coalesce(b.controllers, 1) when p.device = 'ps5' then b.controllers end,
      whole_room_zone_id = p.room,
      status = case b.status when 'cancelled' then 'confirmed' else b.status end,
      cancelled_at = null, cancelled_by = null, cancelled_by_id = null, cancel_reason = null
  from place p
  where b.id = p.id
    and (b.starts_at, b.ends_at, b.station_ids, b.status = 'cancelled')
        is distinct from (p.starts_at, p.ends_at, p.ids, false);
  delete from private.booking_targets t where t.booking_id is not null;

  -- Once, and not every minute. What a person has settled stays settled while it is the same.
  insert into public.sync_conflicts (kind, station_id, booking_id, gg_booking_uuid, detail)
  select distinct on (c.kind, c.uuid, c.station) c.kind, c.station, c.booking, c.uuid, c.detail
  from jsonb_to_recordset(found_conflicts)
    as c (kind public.sync_conflict_kind, station text, booking uuid, uuid uuid, detail jsonb)
  where not exists (
    select from public.sync_conflicts old
    where old.kind = c.kind and old.gg_booking_uuid = c.uuid
      and old.station_id is not distinct from c.station and old.detail = c.detail
      and old.resolved_by is not null
  )
  on conflict (kind, gg_booking_uuid, station_id) where resolved_at is null
  do update set booking_id = excluded.booking_id, detail = excluded.detail
  where (sync_conflicts.booking_id, sync_conflicts.detail)
        is distinct from (excluded.booking_id, excluded.detail);
  update public.sync_conflicts old set resolved_at = p_at
  where old.resolved_at is null
    and old.gg_booking_uuid in (
      select b.ggleap_booking_uuid from public.bookings b where b.id = any (p_bookings)
    )
    and not exists (
      select from jsonb_to_recordset(found_conflicts)
        as c (kind public.sync_conflict_kind, station text, uuid uuid)
      where c.kind = old.kind and c.uuid = old.gg_booking_uuid
        and c.station is not distinct from old.station_id
    );
end;
$$;

-- Takes over ggLeap's answer to a question that was asked at `p_at`.
--   p_bookings  [{uuid, starts_at, ends_at, device_uuids, user_uuid, state, metadata, raw, codes}],
--               each uuid once. `codes`: what may be a code of ours in its name.
--   p_seen      every id ggLeap named, also of a booking we could not read.
--   p_from, p_to  the starts this answer is complete for. Empty: it says nothing about what is not in it.
--   p_far_next  given when this was a turn of the later days: where the next one starts.
-- Answers with the ggLeap ids of all bookings that were missing twice in a row, oldest first.
create function public.save_booking_sync(
  p_at timestamptz, p_bookings jsonb, p_seen uuid[],
  p_from timestamptz default null, p_to timestamptz default null,
  p_near boolean default false, p_far_next date default null
)
returns uuid[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  each record;
  same_place boolean;
  known_state text;
  skipped uuid[] := '{}';
  place uuid[] := '{}';
  new_booking public.bookings;
  missing uuid[];
begin
  perform private.lock_stations(array(select s.id from public.stations s), null);
  perform 1 from public.bookings b
  where b.ggleap_booking_uuid = any (p_seen)
     or b.code in (select jsonb_array_elements_text(d.codes)
                   from jsonb_to_recordset(p_bookings) as d (codes jsonb))
     or (b.status = 'confirmed' and b.starts_at >= p_from and b.starts_at < p_to)
  order by b.id
  for no key update;

  insert into public.gg_bookings as g
    (uuid, starts_at, ends_at, device_uuids, user_uuid, state, metadata, raw, synced_at)
  select d.uuid, d.starts_at, d.ends_at, d.device_uuids, d.user_uuid, d.state, d.metadata, d.raw, p_at
  from jsonb_to_recordset(p_bookings) as d (
    uuid uuid, starts_at timestamptz, ends_at timestamptz, device_uuids uuid[], user_uuid uuid,
    state text, metadata jsonb, raw jsonb
  )
  on conflict (uuid) do update
  set starts_at = excluded.starts_at, ends_at = excluded.ends_at,
      device_uuids = excluded.device_uuids, user_uuid = excluded.user_uuid, state = excluded.state,
      metadata = excluded.metadata, raw = excluded.raw, synced_at = excluded.synced_at;

  -- Rule 2: a booking that carries our code, under an id that we don't know. Live ones first.
  for each in
    select b.id, g.uuid, g.state, g.starts_at, g.ends_at, g.device_uuids
    from jsonb_to_recordset(p_bookings) as d (uuid uuid, codes text[])
    join public.gg_bookings g on g.uuid = d.uuid
    join public.bookings b on b.code = any (d.codes) and b.source <> 'ggleap'
    where not exists (select from public.bookings k where k.ggleap_booking_uuid = d.uuid)
    order by b.id, g.state <> 'live', g.uuid
  loop
    select * into new_booking from public.bookings b where b.id = each.id;
    -- Whatever we send is in this place. A copy that staff made is somewhere else, and is theirs.
    same_place := each.starts_at = new_booking.starts_at and each.ends_at = new_booking.ends_at
      and array(select s.id collate "C" from public.stations s
                where s.ggleap_device_uuid = any (each.device_uuids) order by 1)
          = new_booking.station_ids;

    if new_booking.ggleap_booking_uuid is null then
      if new_booking.status = 'pending_sync' or (same_place and each.state = 'live') then
        perform private.adopt_booking(each.id, each.uuid, p_at);
      end if;
      continue;
    end if;
    continue when each.state <> 'live';

    select g.state into known_state from public.gg_bookings g
    where g.uuid = new_booking.ggleap_booking_uuid and g.uuid = any (p_seen);
    if private.is_unwanted(new_booking) then
      if same_place then
        perform private.queue_delete(new_booking, each.uuid, 'Other', p_at);
        skipped := skipped || each.uuid;
      end if;
    elsif new_booking.status = 'completed' or known_state = 'finished' then
      -- That visit is over, so this is another one.
      null;
    elsif new_booking.cancelled_by = 'ggleap' or known_state = 'deleted' then
      -- The one we knew is gone and this one is there.
      update public.bookings b set ggleap_booking_uuid = each.uuid, confirmed_at = p_at
      where b.id = each.id;
    elsif same_place then
      -- Two tries of ours landed.
      if known_state = 'live' then
        perform private.queue_delete(new_booking, each.uuid, 'Other', p_at);
      end if;
      skipped := skipped || each.uuid;
    end if;
  end loop;

  -- Rule 3: made in ggLeap. One that is on no station of ours stays in `gg_bookings` only.
  for each in
    select g.uuid, g.starts_at, g.ends_at, s.ids, s.device
    from jsonb_to_recordset(p_bookings) as d (uuid uuid)
    join public.gg_bookings g on g.uuid = d.uuid
    cross join lateral (
      select array_agg(st.id collate "C" order by st.id collate "C") as ids, min(st.device) as device
      from public.stations st where st.ggleap_device_uuid = any (g.device_uuids)
    ) s
    where g.state = 'live' and g.ends_at > p_at and s.ids is not null and g.uuid <> all (skipped)
      and not exists (select from public.bookings b where b.ggleap_booking_uuid = g.uuid)
    order by g.uuid
  loop
    loop
      insert into public.bookings
        (code, device, station_ids, status, starts_at, ends_at, source, ggleap_booking_uuid,
         confirmed_at)
      values (private.new_booking_code(), each.device, each.ids, 'confirmed', each.starts_at,
              each.ends_at, 'ggleap', each.uuid, p_at)
      on conflict (code) do nothing;
      exit when found;
    end loop;
  end loop;

  update public.gg_bookings g set booking_id = b.id
  from public.bookings b
  where b.ggleap_booking_uuid = g.uuid and g.uuid = any (p_seen) and g.booking_id is distinct from b.id;
  update public.bookings b set ggleap_missing_since = null, ggleap_misses = 0
  where b.ggleap_booking_uuid = any (p_seen) and b.ggleap_misses > 0;

  -- The bookings we know, one by one.
  for each in
    select b as booking, g.state, g.starts_at, g.ends_at, g.device_uuids
    from jsonb_to_recordset(p_bookings) as d (uuid uuid)
    join public.gg_bookings g on g.uuid = d.uuid
    join public.bookings b on b.ggleap_booking_uuid = g.uuid
    order by b.id
  loop
    new_booking := each.booking;
    if private.is_unwanted(new_booking) then
      -- Its deletion failed, or this answer is older than the deletion.
      if each.state = 'live' and each.ends_at > p_at then
        perform private.queue_delete(new_booking, null, 'Canceled', p_at);
      end if;
    elsif each.state <> 'live' then
      if new_booking.status in ('pending_sync', 'confirmed', 'checked_in')
         and new_booking.ends_at > p_at then
        perform private.end_by_ggleap(new_booking.id, each.state = 'finished', p_at);
      end if;
    elsif each.ends_at > p_at or new_booking.ends_at > p_at then
      -- Rule 1. One that ggLeap had dropped and shows again comes back.
      if new_booking.status in ('confirmed', 'checked_in')
         or (new_booking.status = 'cancelled' and each.ends_at > p_at) then
        place := place || new_booking.id;
      end if;
    end if;
  end loop;
  perform private.place_bookings(place, p_at);

  -- Rule 4. Only a booking that ggLeap had before we asked can be missing from the answer.
  update public.bookings b
  set ggleap_missing_since = coalesce(b.ggleap_missing_since, p_at),
      ggleap_misses = b.ggleap_misses + 1
  where b.status = 'confirmed' and b.starts_at >= p_from and b.starts_at < p_to
    and b.ends_at > p_at and b.confirmed_at < p_at and b.ggleap_misses < 2
    and b.ggleap_booking_uuid <> all (p_seen);
  missing := array(
    select b.ggleap_booking_uuid from public.bookings b
    where b.status = 'confirmed' and b.ggleap_misses >= 2 and b.ends_at > p_at
    order by b.ggleap_missing_since, b.id
  );

  delete from public.gg_bookings g
  where (g.starts_at >= p_from and g.starts_at < p_to and g.uuid <> all (p_seen))
     or g.ends_at < p_at - interval '7 days';
  -- Nobody has to settle what is over.
  update public.sync_conflicts c set resolved_at = p_at
  where c.resolved_at is null and not exists (
    select from public.gg_bookings g
    where g.uuid = c.gg_booking_uuid and g.state = 'live' and g.ends_at > p_at
  );

  update private.booking_sync s
  set near_at = case when p_near then p_at else s.near_at end,
      far_at = case when p_far_next is not null then p_at else s.far_at end,
      far_next = coalesce(p_far_next, s.far_next)
  where s.id = 1;
  return missing;
end;
$$;

-- The end of rule 4: ggLeap was asked for this booking itself and does not have it.
create function public.end_missing_booking(p_uuid uuid, p_at timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  missing_id uuid;
begin
  select b.id into missing_id from public.bookings b
  where b.ggleap_booking_uuid = p_uuid and b.status = 'confirmed' and b.ggleap_misses >= 2
  for no key update;
  if found then perform private.end_by_ggleap(missing_id, false, p_at); end if;
end;
$$;

grant execute on function
  public.claim_outbox(integer, uuid, timestamptz),
  public.settle_outbox(uuid, uuid, jsonb, timestamptz),
  public.booking_outcome(uuid),
  public.booking_sync_context(timestamptz),
  public.save_booking_sync(
    timestamptz, jsonb, uuid[], timestamptz, timestamptz, boolean, date
  ),
  public.end_missing_booking(uuid, timestamptz)
to service_role;

-- Bookings from before this migration still have to reach ggLeap.
insert into public.ggleap_outbox (op, idempotency_key, booking_id, profile_id, next_attempt_at)
select 'create_booking', b.id, b.id, b.profile_id, now()
from public.bookings b where b.status = 'pending_sync';
