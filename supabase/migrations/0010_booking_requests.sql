-- Booking approval, 2 of 2 (owner, 26 Dec): a customer's booking is a request, and staff make it a
-- booking, here or by entering it in ggLeap. Nothing reaches ggLeap before that.
--
--   requested -> pending_sync -> confirmed     staff said yes here, and it is sent
--   requested -> confirmed                     staff entered it in ggLeap, with its code or a Yes here
--   pending_sync -> requested                  ggLeap refused it and has one like it: staff are asked
--   requested -> refused | expired | cancelled its seats are free in the same transaction
--
-- Locks: whoever ends or decides a request takes all stations first (`private.lock_requests`), because
-- a booking of ggLeap may get its seats. Then the bookings by id, as in 0008_sync.sql.

create type public.request_refusal as enum
  ('seats_not_available', 'center_closed', 'phone_unreachable', 'other');

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
alter table public.settings
  add column request_minutes integer not null default 30 check (request_minutes between 5 and 1440);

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
  race_slot_step_minutes,
  request_minutes
from public.settings;

-- ---------------------------------------------------------------------------
-- The audit log. T-038 builds its screen.
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  -- Empty when no person did it. No foreign key: the row must outlive the account, unchanged.
  actor_id    uuid,
  actor_role  public.user_role,
  action      text not null check (char_length(action) between 1 and 100),
  entity      text not null,
  entity_id   text not null,
  before      jsonb,
  after       jsonb,
  amount_ils  numeric(8, 2),
  ip          inet,
  user_agent  text check (char_length(user_agent) <= 500),
  created_at  timestamptz not null default now(),
  constraint a_person_has_a_role check ((actor_id is null) = (actor_role is null))
);
comment on table public.audit_log is
  'Append-only, for every role. Never a customer''s name or phone: nothing here can be erased.';
create index audit_log_created_at_idx on public.audit_log (created_at desc);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);

create function private.refuse_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'the audit log is append-only' using errcode = 'insufficient_privilege';
end;
$$;
-- For each statement, so that one that reaches no row is refused too, and so is `truncate`.
create trigger append_only before update or delete or truncate on public.audit_log
  for each statement execute function private.refuse_change();
alter table public.audit_log enable always trigger append_only;

alter table public.audit_log enable row level security;
create policy "Owners read" on public.audit_log for select to authenticated
  using ((select private.is_owner()));
grant select on public.audit_log to authenticated;

-- ---------------------------------------------------------------------------
-- bookings
-- ---------------------------------------------------------------------------
drop trigger queue_create on public.bookings;
drop trigger queue_delete on public.bookings;

alter table public.bookings
  alter column status set default 'requested',
  -- Stays after the decision, and tells what was a request from what never was.
  add column request_expires_at timestamptz,
  -- When it was confirmed, refused or ran out.
  add column decided_at timestamptz,
  -- Empty when ggLeap or the clock decided.
  add column decided_by uuid references public.profiles (id) on delete set null,
  add column refusal_reason public.request_refusal,
  -- Staff said yes by entering it in ggLeap.
  add column confirmed_in_ggleap boolean not null default false;

-- What was booked before there was an approval. An order that was never tried waits for staff now.
with unsent as (
  delete from public.ggleap_outbox o using public.bookings b
  where b.id = o.booking_id and o.op = 'create_booking' and o.status = 'queued' and o.attempts = 0
    and b.status = 'pending_sync'
  returning o.booking_id
)
update public.bookings b
set status = 'requested', request_expires_at = least(now() + interval '30 minutes', b.starts_at)
from unsent where b.id = unsent.booking_id;
-- The rest was sent, or may have been.
update public.bookings b set decided_at = coalesce(b.confirmed_at, b.created_at)
where b.source <> 'ggleap' and b.status <> 'requested';

alter table public.bookings
  -- Only while it waits: staff can move the booking to an earlier time later.
  add constraint a_request_runs_out_by_its_start check (
    status <> 'requested' or (request_expires_at is not null and request_expires_at <= starts_at)
  ),
  -- THE RULE. No insert and no update makes a booking of ours without a yes.
  add constraint nothing_goes_out_without_a_yes check (
    source = 'ggleap' or decided_at is not null or status in ('requested', 'cancelled')
  ),
  add constraint a_refusal_has_a_reason check (
    (refusal_reason is not null) = (status = 'refused')
  );

create index bookings_decided_by_idx on public.bookings (decided_by) where decided_by is not null;
create index bookings_waiting_idx on public.bookings (request_expires_at)
  where status = 'requested';
create index bookings_decided_at_idx on public.bookings (coalesce(decided_at, cancelled_at))
  where request_expires_at is not null;
drop index public.bookings_open_by_phone_idx;
create index bookings_open_by_phone_idx on public.bookings (customer_phone, ends_at)
  where status in ('requested', 'pending_sync', 'confirmed', 'checked_in');

-- Who of the staff it was is nothing for a customer, who shares the role `authenticated` with them.
revoke select on public.bookings from authenticated;
grant select (
  id, code, profile_id, customer_name, customer_phone, device, station_ids, status, starts_at, ends_at,
  controllers, whole_room_zone_id, source, ggleap_booking_uuid, idempotency_key, request_hash,
  estimated_total_ils, checked_in_at, cancelled_at, cancelled_by, cancel_reason, created_at, updated_at,
  confirmed_at, ggleap_missing_since, ggleap_misses, request_expires_at, decided_at, refusal_reason,
  confirmed_in_ggleap
) on public.bookings to authenticated;

-- Whether a create went out since staff said yes and got no answer, so that a copy in ggLeap may be
-- ours. A look alone does not count, nor does a create that was refused.
alter table public.ggleap_outbox add column create_tried boolean not null default false;
update public.ggleap_outbox o set create_tried = true
where o.op = 'create_booking' and (o.attempts > 0 or o.status = 'sending');

-- Whether it carries the code of a booking of ours. The code itself is not kept: it can be the first
-- word of a name.
alter table public.gg_bookings add column has_our_code boolean not null default false;

-- Staff said that this booking of ggLeap is not the customer's. Who said so is in the audit log.
create table private.different_bookings (
  booking_id           uuid not null references public.bookings (id) on delete cascade,
  ggleap_booking_uuid  uuid not null,
  created_at           timestamptz not null default now(),
  primary key (booking_id, ggleap_booking_uuid)
);
alter table private.different_bookings enable row level security;

-- A request, or one that ended as a request. ggLeap has nothing of it from us, so a booking there with
-- its code was made by staff, and is theirs.
create function private.was_never_sent(p_booking public.bookings)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_booking.source <> 'ggleap' and (
    p_booking.status in ('requested', 'refused', 'expired')
    or (p_booking.status = 'cancelled' and p_booking.decided_at is null)
  );
$$;

-- Over for us, so it must not be in ggLeap either.
create or replace function private.is_unwanted(p_booking public.bookings)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_booking.status in ('failed', 'no_show')
    or (p_booking.status = 'cancelled' and p_booking.cancelled_by <> 'ggleap'
        and not private.was_never_sent(p_booking));
$$;

create or replace function private.queue_for_ggleap()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  now_at constant timestamptz := clock_timestamp();
begin
  if new.status = 'pending_sync' then
    -- Later, so that the server of whoever said yes can send it at once.
    insert into public.ggleap_outbox as o
      (op, idempotency_key, booking_id, profile_id, next_attempt_at)
    values ('create_booking', new.id, new.id, new.profile_id, now_at + interval '10 seconds')
    -- Staff say yes for the second time (`back_to_request`). An earlier try can still have landed, so
    -- this one counts as a second try, which looks first.
    on conflict (op, idempotency_key) do update
    set status = 'queued', attempts = 1, create_tried = false, next_attempt_at = least(now_at, new.decided_at),
        first_attempt_at = null, give_up_at = null, finished_at = null, last_error = null,
        -- One from before this yes that got no answer. If this ends, it must still be looked for.
        payload = case when o.create_tried or o.payload ? 'tried_before'
                  then '{"tried_before": true}' else '{}' end::jsonb;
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

-- The order to send is written when staff say yes, in the same transaction. The constraint above keeps
-- an insert from being a way around that.
create trigger queue_create after insert on public.bookings
  for each row when (new.status = 'pending_sync')
  execute function private.queue_for_ggleap();
create trigger queue_approved after update of status on public.bookings
  for each row when (new.status = 'pending_sync' and old.status = 'requested')
  execute function private.queue_for_ggleap();
create trigger queue_delete after update of status on public.bookings
  for each row when (
    new.status in ('cancelled', 'no_show')
    and old.status not in ('cancelled', 'no_show', 'failed', 'requested', 'refused', 'expired')
    and new.cancelled_by is distinct from 'ggleap'
  )
  execute function private.queue_for_ggleap();

create or replace function public.claim_outbox(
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
      -- Nothing goes out that nobody approved, whoever wrote the order.
      and not (o.op = 'create_booking' and exists (
        select from public.bookings b where b.id = o.booking_id and private.was_never_sent(b)
      ))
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
        -- Nobody heard from the sender before this one, so it may have sent it.
        create_tried = o.create_tried or (o.op = 'create_booking' and o.status = 'sending'),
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
    'create_tried', c.create_tried,
    -- Copies with a code of ours that were deleted or over when we last heard of them. Those are staff's:
    -- a copy of ours is taken over as soon as we hear of it.
    'known_dead', (
      select coalesce(jsonb_agg(g.uuid), '[]') from public.gg_bookings g
      where g.has_our_code and g.state <> 'live'
        and g.starts_at > b.starts_at - interval '1 day' and g.starts_at < b.ends_at
    ),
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

-- ---------------------------------------------------------------------------
-- What ggLeap has at the place of a request
-- ---------------------------------------------------------------------------

-- A booking of ggLeap that may still become one of ours: it is not another one already, nor a visit
-- that staff ended here.
create function private.is_nobodys(p_uuid uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select not exists (
    select from public.bookings k
    where k.ggleap_booking_uuid = p_uuid
      and (k.source <> 'ggleap' or k.status in ('checked_in', 'completed') or private.is_unwanted(k))
  );
$$;

-- Live bookings of ggLeap on these seats at this time that are not this booking. One that we are about
-- to delete there does not count.
create function private.others_in_ggleap(p_booking public.bookings)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select g.uuid from public.gg_bookings g
  where g.state = 'live' and g.starts_at < p_booking.ends_at and g.ends_at > p_booking.starts_at
    and exists (
      select from public.stations s
      where s.id = any (p_booking.station_ids) and s.ggleap_device_uuid = any (g.device_uuids)
    )
    and not exists (
      select from public.bookings k
      where k.ggleap_booking_uuid = g.uuid and (k.id = p_booking.id or private.is_unwanted(k))
    );
$$;

-- THE RULE for "the same booking" (owner, 26 Dec, for now). A booking of ggLeap is the customer's when
-- it carries the request's code (`save_booking_sync` asks here), or when staff say so on our page. Equal
-- seats and times alone are a question to staff: see `lookalikes`.
create function private.is_same_booking(p_booking public.bookings, p_codes text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_booking.code = any (p_codes), false);
$$;

-- The bookings of ggLeap about which staff must say whether they are this one: live, on exactly its
-- seats and times, without a code of ours, and not answered yet.
create function private.lookalikes(p_booking public.bookings)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select g.uuid
  from private.others_in_ggleap(p_booking) as other join public.gg_bookings g on g.uuid = other
  where g.starts_at = p_booking.starts_at and g.ends_at = p_booking.ends_at and not g.has_our_code
    and cardinality(g.device_uuids) = cardinality(p_booking.station_ids)
    and p_booking.station_ids = array(
      select s.id collate "C" from public.stations s
      where s.ggleap_device_uuid = any (g.device_uuids) order by 1
    )
    and private.is_nobodys(g.uuid)
    and not exists (
      select from private.different_bookings d
      where d.booking_id = p_booking.id and d.ggleap_booking_uuid = g.uuid
    );
$$;

-- What ggLeap said about these bookings, as `bookingRow` in gg-booking.ts makes them.
create function private.save_gg_bookings(p_bookings jsonb, p_at timestamptz)
returns void
language sql
volatile
set search_path = ''
as $$
  insert into public.gg_bookings as g
    (uuid, starts_at, ends_at, device_uuids, user_uuid, state, metadata, raw, has_our_code, synced_at)
  select d.uuid, d.starts_at, d.ends_at, d.device_uuids, d.user_uuid, d.state, d.metadata, d.raw,
         exists (
           select from public.bookings b where b.code = any (d.codes) and b.source <> 'ggleap'
         ), p_at
  from jsonb_to_recordset(p_bookings) as d (
    uuid uuid, starts_at timestamptz, ends_at timestamptz, device_uuids uuid[], user_uuid uuid,
    state text, metadata jsonb, raw jsonb, codes text[]
  )
  on conflict (uuid) do update
  set starts_at = excluded.starts_at, ends_at = excluded.ends_at,
      device_uuids = excluded.device_uuids, user_uuid = excluded.user_uuid, state = excluded.state,
      metadata = excluded.metadata, raw = excluded.raw, has_our_code = excluded.has_our_code,
      synced_at = excluded.synced_at
  where g.synced_at <= excluded.synced_at;
$$;

-- ---------------------------------------------------------------------------
-- Deciding. The callers hold the locks of `lock_requests`.
-- ---------------------------------------------------------------------------

-- These requests, and the bookings that may get their seats. All stations, as in the sync.
create function private.lock_requests(p_ids uuid[])
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  perform private.lock_stations(array(select s.id from public.stations s), null);
  perform 1 from public.bookings b
  where b.id = any (p_ids)
     or b.ggleap_booking_uuid in (
       select other from public.bookings r cross join private.others_in_ggleap(r) as other
       where r.id = any (p_ids)
     )
  order by b.id
  for no key update;
end;
$$;

create function private.audit_booking(
  p_action text, p_before public.bookings, p_after public.bookings,
  p_actor uuid, p_role public.user_role, p_ip inet, p_user_agent text
)
returns void
language sql
volatile
set search_path = ''
as $$
  insert into public.audit_log
    (actor_id, actor_role, action, entity, entity_id, before, after, ip, user_agent)
  select p_actor, p_role, p_action, 'booking', p_after.id::text, old.state, new.state, p_ip,
         nullif(left(p_user_agent, 500), '')
  from (select jsonb_build_object(
    'status', p_before.status, 'request_expires_at', p_before.request_expires_at,
    'station_ids', p_before.station_ids, 'starts_at', p_before.starts_at, 'ends_at', p_before.ends_at
  )) as old (state)
  cross join (select jsonb_strip_nulls(jsonb_build_object(
    'status', p_after.status, 'refusal_reason', p_after.refusal_reason,
    'ggleap_booking_uuid', p_after.ggleap_booking_uuid
  ))) as new (state);
$$;

-- Its seats are free, or go to the bookings of ggLeap that waited for them.
create function private.give_seats_back(p_booking public.bookings, p_at timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  others uuid[];
begin
  delete from public.station_occupancy o where o.booking_id = p_booking.id;
  others := array(
    select b.id from public.bookings b
    where b.ggleap_booking_uuid in (select private.others_in_ggleap(p_booking))
      and b.status in ('confirmed', 'checked_in') and b.ends_at > p_at
  );
  if cardinality(others) > 0 then perform private.place_bookings(others, p_at); end if;
  -- It was sent before it went back to staff, and a try without an answer can still land.
  if p_booking.ggleap_booking_uuid is not null or exists (
    select from public.ggleap_outbox o
    where o.booking_id = p_booking.id and o.op = 'create_booking'
      and (o.create_tried or o.payload ? 'tried_before')
  ) then
    perform private.queue_delete(p_booking, null, 'Canceled', p_at);
  end if;
end;
$$;

create function private.end_request(
  p_id uuid, p_status public.booking_status, p_reason public.request_refusal, p_at timestamptz,
  p_actor uuid default null, p_role public.user_role default null, p_ip inet default null,
  p_user_agent text default null
)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  request public.bookings;
  ended public.bookings;
begin
  select * into strict request from public.bookings b where b.id = p_id and b.status = 'requested';
  update public.bookings b
  set status = p_status, refusal_reason = p_reason, decided_at = p_at, decided_by = p_actor
  where b.id = p_id
  returning * into ended;
  perform private.audit_booking(
    case p_status when 'refused' then 'booking_refused' else 'booking_expired' end,
    request, ended, p_actor, p_role, p_ip, p_user_agent
  );
  perform private.give_seats_back(ended, p_at);
end;
$$;

-- Whether a request that ran out can still be what ggLeap has now: its seats there are ours, and free
-- or held by that very booking. Not while a try of ours is still to be deleted there.
create function private.can_come_back(p_id uuid, p_uuid uuid, p_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select from public.gg_bookings g
    where g.uuid = p_uuid and cardinality(g.device_uuids) > 0
      and cardinality(g.device_uuids) = (
        select count(*) from public.stations s where s.ggleap_device_uuid = any (g.device_uuids)
      )
      and not exists (
        select from public.station_occupancy o join public.stations s on s.id = o.station_id
        where s.ggleap_device_uuid = any (g.device_uuids)
          and o.during && tstzrange(g.starts_at, g.ends_at)
          and (o.expires_at is null or o.expires_at > p_at)
          and not exists (
            select from public.bookings k where k.id = o.booking_id and k.ggleap_booking_uuid = p_uuid
          )
      )
  ) and not exists (
    select from public.ggleap_outbox o
    where o.booking_id = p_id and o.op = 'delete_booking' and o.status in ('queued', 'sending')
  );
$$;

-- Staff entered it in ggLeap: that is their yes, and nothing is sent. If the sync took it for a booking
-- of its own before, that copy goes. Without an actor its code said so.
create function private.confirm_by_ggleap(
  p_id uuid, p_uuid uuid, p_at timestamptz, p_actor uuid default null,
  p_role public.user_role default null, p_ip inet default null, p_user_agent text default null
)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  request public.bookings;
  confirmed public.bookings;
begin
  select * into strict request from public.bookings b
  where b.id = p_id and b.status in ('requested', 'expired');
  delete from public.bookings b where b.ggleap_booking_uuid = p_uuid and b.source = 'ggleap';
  update public.bookings b
  set status = 'confirmed', ggleap_booking_uuid = p_uuid, confirmed_at = p_at, decided_at = p_at,
      decided_by = p_actor, confirmed_in_ggleap = true
  where b.id = p_id
  returning * into confirmed;
  perform private.audit_booking(
    'booking_confirmed_in_ggleap', request, confirmed, p_actor, p_role, p_ip, p_user_agent
  );
end;
$$;

-- Staff said yes, but ggLeap refused it and has one like it. They are asked whether it is the same.
create function private.back_to_request(p_id uuid, p_at timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  approved public.bookings;
  request public.bookings;
begin
  select * into strict approved from public.bookings b where b.id = p_id and b.status = 'pending_sync';
  update public.bookings b
  set status = 'requested', decided_at = null, decided_by = null,
      request_expires_at = least(p_at + s.request_minutes * interval '1 minute', b.starts_at)
  from public.settings s
  where b.id = p_id
  returning b.* into request;
  perform private.audit_booking('booking_back_to_request', approved, request, null, null, null, null);
end;
$$;

-- As in 0008_sync.sql, but where the booking would fail and staff entered one like it in ggLeap, it
-- goes back to them as a request. `refused` and `absent` name what is in the way:
--   clashes: [{uuid, codes, devices, row}]
-- where `devices` are those of ours that it holds, and `row` is as in the sync, or null.
create or replace function public.settle_outbox(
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
  -- It only looked, or was held back.
  no_create constant boolean := not_sent or coalesce((p_result ->> 'no_create')::boolean, false);
  task public.ggleap_outbox;
  booking public.bookings;
  now_at timestamptz;
  tries integer;
  next_at timestamptz;
  next_status public.outbox_status;
  taken text[] := '{}';
  only_unwanted boolean := false;
  ask_staff boolean := false;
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
    if not private.was_never_sent(booking) then
      perform private.adopt_booking(booking.id, (p_result ->> 'uuid')::uuid, now_at);
      if result = 'gone' then perform private.end_by_ggleap(booking.id, false, now_at); end if;
    -- From here on: a try that landed after the booking had gone back to staff.
    elsif result = 'landed' and booking.status = 'requested' then
      perform private.confirm_by_ggleap(booking.id, (p_result ->> 'uuid')::uuid, now_at);
    elsif result = 'landed' then
      perform private.queue_delete(booking, (p_result ->> 'uuid')::uuid, 'Canceled', now_at);
    end if;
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

  if task.op = 'create_booking' and next_status = 'failed' then
    perform private.save_gg_bookings((
      select coalesce(jsonb_agg(c.clash -> 'row'), '[]')
      from jsonb_array_elements(coalesce(p_result -> 'clashes', '[]')) as c (clash)
      where jsonb_typeof(c.clash -> 'row') = 'object'
    ), now_at);
    ask_staff := exists (select from private.lookalikes(booking));
  end if;

  update public.ggleap_outbox o
  set status = next_status, attempts = tries, claim = null, claimed_until = null,
      -- Nobody knows whether it landed. After a refusal we know that it did not.
      create_tried = o.create_tried
        or (o.op = 'create_booking' and result = 'retry' and not no_create),
      next_attempt_at = coalesce(next_at, o.next_attempt_at),
      finished_at = case when next_status <> 'queued' then now_at end,
      last_error = left(p_result ->> 'error', 500),
      payload = case when next_status in ('failed', 'dead') and task.op = 'create_booking'
                then o.payload || jsonb_build_object('stations', taken) else o.payload end
  where o.id = p_id;

  if ask_staff then
    perform private.back_to_request(booking.id, now_at);
  elsif task.op = 'create_booking' and next_status in ('failed', 'dead') then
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

-- `p_at` is for tests. `p_actor` is who is signed in: see `public.decide_request`.
create function private.decide_request(
  p_actor uuid, p_booking_id uuid, p_decision text, p_reason public.request_refusal, p_ip text,
  p_user_agent text, p_at timestamptz default null, p_ggleap_booking uuid default null
)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  actor_role public.user_role;
  request public.bookings;
  approved public.bookings;
  asked uuid[];
  now_at timestamptz;
begin
  -- Before anything else, so that nobody else learns anything or makes others wait.
  if not exists (
    select from public.profiles p
    where p.id = p_actor and p.role in ('staff', 'owner') and p.deleted_at is null
  ) then
    return 'forbidden';
  end if;
  if p_booking_id is null or p_decision is null
     or p_decision not in ('confirm', 'refuse', 'same', 'different')
     or (p_decision = 'refuse' and p_reason is null)
     or (p_decision in ('same', 'different') and p_ggleap_booking is null) then
    return 'invalid';
  end if;

  -- With the locks of all stations first, as the next line takes them.
  perform public.end_expired_requests(p_at);
  perform private.lock_requests(array[p_booking_id]);
  -- Again, because waiting took time. Locked, so that the role can't change before this is written.
  select p.role into actor_role from public.profiles p
  where p.id = p_actor and p.role in ('staff', 'owner') and p.deleted_at is null
  for share;
  if not found then return 'forbidden'; end if;

  select * into request from public.bookings b
  where b.id = p_booking_id and b.request_expires_at is not null;
  if not found then return 'invalid'; end if;
  now_at := coalesce(p_at, clock_timestamp());

  if request.status <> 'requested' then
    return case
      when request.status = 'expired' then 'expired'
      -- By its code, a moment ago. When a colleague said so, it is decided.
      when request.confirmed_in_ggleap and request.decided_by is null
           and request.status in ('confirmed', 'checked_in', 'completed') then
        case when p_decision = 'confirm'
               or (p_decision = 'same' and request.ggleap_booking_uuid = p_ggleap_booking)
             then 'confirmed' else 'in_ggleap' end
      else 'already_decided'
    end;
  end if;
  -- The tick ends it, after a last look in ggLeap.
  if request.request_expires_at <= now_at then return 'expired'; end if;

  asked := array(select private.lookalikes(request));
  if p_decision in ('same', 'different') then
    if p_ggleap_booking <> all (asked) then return 'changed'; end if;
    if p_decision = 'same' then
      perform private.confirm_by_ggleap(
        request.id, p_ggleap_booking, now_at, p_actor, actor_role, p_ip::inet, p_user_agent
      );
      return 'confirmed';
    end if;
    insert into private.different_bookings (booking_id, ggleap_booking_uuid)
    values (request.id, p_ggleap_booking);
    approved := request;
    approved.ggleap_booking_uuid := p_ggleap_booking;
    perform private.audit_booking(
      'ggleap_booking_is_different', request, approved, p_actor, actor_role, p_ip::inet, p_user_agent
    );
    return 'noted';
  end if;
  if cardinality(asked) > 0 then return 'needs_answer'; end if;

  if p_decision = 'refuse' then
    perform private.end_request(
      request.id, 'refused', p_reason, now_at, p_actor, actor_role, p_ip::inet, p_user_agent
    );
    return 'refused';
  end if;
  if exists (select from private.others_in_ggleap(request)) then return 'clash'; end if;
  update public.bookings b
  set status = 'pending_sync', decided_at = now_at, decided_by = p_actor
  where b.id = request.id
  returning * into approved;
  perform private.audit_booking(
    'booking_confirmed', request, approved, p_actor, actor_role, p_ip::inet, p_user_agent
  );
  return 'approved';
end;
$$;

-- What a person decides, as that person. Who is staff is said by `private.is_staff`, as in every policy.
-- `approved`: it can be sent now. The IP and the device come
-- from the headers of the request to our server.
create function public.decide_request(
  p_booking_id uuid, p_decision text, p_reason public.request_refusal default null,
  p_ip text default null, p_user_agent text default null, p_ggleap_booking uuid default null
)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select case when private.is_staff() then private.decide_request(
    (select auth.uid()), p_booking_id, p_decision, p_reason, p_ip, p_user_agent, null,
    p_ggleap_booking
  ) else 'forbidden' end;
$$;

-- When to look in ggLeap before a decision. No row: there is nothing to look for, or the sync is off.
create function public.request_look(p_booking_id uuid, p_at timestamptz default null)
returns table (asked_at timestamptz, starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_at, clock_timestamp()), b.starts_at, b.ends_at
  from public.bookings b cross join public.settings s
  where b.id = p_booking_id and b.status = 'requested' and s.sync_enabled;
$$;

-- For the tick, whether or not ggLeap can be asked. The bookings job ends a request as soon as it has
-- looked in ggLeap after its time ran out (`save_booking_sync`). This ends the others: at once while
-- the sync is off, and else 10 minutes later, or 2 minutes after the start. Booking and deciding call it
-- too, because the tick can be down.
create function public.end_expired_requests(p_at timestamptz default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  now_at timestamptz := coalesce(p_at, clock_timestamp());
  due uuid[];
  each uuid;
begin
  due := array(
    select b.id from public.bookings b cross join public.settings s
    where b.status = 'requested' and b.request_expires_at <= now_at
      and (not s.sync_enabled or b.starts_at <= now_at - interval '2 minutes'
           or b.request_expires_at <= now_at - interval '10 minutes')
  );
  if cardinality(due) = 0 then return 0; end if;
  perform private.lock_requests(due);
  -- Decided while this waited.
  due := array(
    select b.id from public.bookings b where b.id = any (due) and b.status = 'requested' order by b.id
  );
  foreach each in array due loop
    perform private.end_request(each, 'expired', null, now_at);
  end loop;
  return cardinality(due);
end;
$$;

-- ---------------------------------------------------------------------------
-- Booking makes a request, and withdrawing one has no cutoff
-- ---------------------------------------------------------------------------
create or replace function private.book_stations(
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
  -- Staff type the name in ggLeap, and the code at its start says whose booking that is.
  if exists (
    select from public.bookings b
    where b.code = substring(customer from '^[^[:alnum:]]*([A-HJ-NP-Z2-9]{6})(?![[:alnum:]])')
  ) then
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

  -- A request that ended keeps neither its seats nor its place in the count below. When there is one,
  -- this locks all stations, and so it comes before ours.
  perform public.end_expired_requests(p_at);
  perform private.lock_stations(ids, p_hold_key);
  now_at := coalesce(p_at, clock_timestamp());

  if exists (
    select from public.profiles p where p.id = any (profiles) and p.booking_paused_until > now_at
  ) then
    return private.refusal('customer_paused');
  end if;
  if (
    select count(*) from public.bookings b
    where b.status in ('requested', 'pending_sync', 'confirmed', 'checked_in')
      and b.ends_at > now_at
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
        controllers, whole_room_zone_id, idempotency_key, request_hash, status, request_expires_at
      )
      select
        private.new_booking_code(), p_profile_id, customer, p_customer_phone, s.device, ids,
        p_starts_at, p_ends_at, p_controllers,
        (select z.id from public.zones z
         where z.whole_room and ids = array(
           select seat.id collate "C" from public.stations seat where seat.zone_id = z.id order by 1
         )),
        p_idempotency_key, request, 'requested',
        least(now_at + rules.request_minutes * interval '1 minute', p_starts_at)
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

create or replace function private.cancel_booking(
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

  -- An approved one can go back to staff while this waits for it (`back_to_request`). Any other never
  -- becomes a request again, so it needs no more than its own lock.
  if exists (
    select from public.bookings b
    where b.id = p_booking_id and b.status in ('requested', 'pending_sync')
  ) then
    perform private.lock_requests(array[p_booking_id]);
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
  -- Staff refuse a request with `decide_request`, which writes down who did.
  if booking.status not in ('requested', 'pending_sync', 'confirmed', 'checked_in')
     or (booking.status = 'requested' and p_by = 'staff')
     or (booking.status = 'checked_in' and p_by = 'customer')
     or booking.ends_at <= now_at then
    return private.refusal('not_cancellable');
  end if;
  if p_by = 'customer' and booking.status <> 'requested'
     and now_at > booking.starts_at - rules.cancel_cutoff_minutes * interval '1 minute' then
    return private.refusal('too_late');
  end if;

  update public.bookings b
  set status = 'cancelled', cancelled_at = now_at, cancelled_by = p_by::public.booking_canceller,
      cancelled_by_id = p_actor, cancel_reason = nullif(left(btrim(p_reason), 500), '')
  where b.id = booking.id
  returning * into booking;
  if booking.decided_at is null and booking.source <> 'ggleap' then
    perform private.give_seats_back(booking, now_at);
  else
    delete from public.station_occupancy o where o.booking_id = booking.id;
  end if;
  return private.booking_answer(booking);
end;
$$;

-- ---------------------------------------------------------------------------
-- The sync
-- ---------------------------------------------------------------------------
drop function public.booking_sync_context(timestamptz);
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
  outbox_waits boolean,
  -- When the requests begin that need a last look in ggLeap.
  ended_requests timestamptz[]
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
         ),
         array(
           select r.starts_at from public.bookings r
           where r.status = 'requested' and r.request_expires_at <= p_at order by r.starts_at
         )
  from public.live_sync_context(p_at) c
  cross join public.settings s cross join private.booking_sync b;
$$;

-- As in 0008_sync.sql, with two steps more: a request whose code is in ggLeap is confirmed, and one whose
-- time ran out before `p_at` ends when this answer is complete for its start.
create or replace function public.save_booking_sync(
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
  heard_before uuid[];
begin
  perform private.lock_stations(array(select s.id from public.stations s), null);
  perform 1 from public.bookings b
  where b.ggleap_booking_uuid = any (p_seen)
     or b.code in (select jsonb_array_elements_text(d.codes)
                   from jsonb_to_recordset(p_bookings) as d (codes jsonb))
     or (b.status = 'confirmed' and b.starts_at >= p_from and b.starts_at < p_to)
     or b.status = 'requested'
     or b.id in (
       select k.id from public.bookings r cross join private.others_in_ggleap(r) as other
       join public.bookings k on k.ggleap_booking_uuid = other
       where r.status = 'requested'
     )
  order by b.id
  for no key update;

  -- An answer can be saved after a newer one. What the newer one said about a booking stays.
  p_bookings := (
    select coalesce(jsonb_agg(d.item), '[]') from jsonb_array_elements(p_bookings) as d (item)
    where not exists (
      select from public.gg_bookings g
      where g.uuid = (d.item ->> 'uuid')::uuid and g.synced_at > p_at
    )
  );
  heard_before := array(
    select g.uuid from jsonb_to_recordset(p_bookings) as d (uuid uuid)
    join public.gg_bookings g on g.uuid = d.uuid
  );
  perform private.save_gg_bookings(p_bookings, p_at);

  -- Staff said yes to a request by entering it with its code. When we could not hear it in time, and
  -- the request ended, it comes back.
  for each in
    select distinct on (b.id) b.id, b.status, g.uuid
    from jsonb_to_recordset(p_bookings) as d (uuid uuid, codes text[])
    join public.gg_bookings g on g.uuid = d.uuid and g.state = 'live' and g.ends_at > p_at
    join public.bookings b on b.status in ('requested', 'expired')
    where private.is_same_booking(b, d.codes)
      and (b.status = 'requested' or private.can_come_back(b.id, g.uuid, p_at))
    order by b.id, g.uuid
  loop
    -- Asked for each, because the one before may have taken it.
    continue when not private.is_nobodys(each.uuid);
    if each.status = 'expired' then
      continue when not private.can_come_back(each.id, each.uuid, p_at);
    end if;
    perform private.confirm_by_ggleap(each.id, each.uuid, p_at);
    -- At once, so that nothing else in this answer gets its seats first.
    if each.status = 'expired' then perform private.place_bookings(array[each.id], p_at); end if;
  end loop;

  -- Rule 2: a booking that carries our code, under an id that we don't know. Live ones first.
  for each in
    select b.id, g.uuid, g.state, g.starts_at, g.ends_at, g.device_uuids
    from jsonb_to_recordset(p_bookings) as d (uuid uuid, codes text[])
    join public.gg_bookings g on g.uuid = d.uuid
    join public.bookings b on b.code = any (d.codes) and b.source <> 'ggleap'
      and not private.was_never_sent(b)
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
      -- One that is not live is ours only when we may have sent it and never heard of it. Else staff
      -- made it before they said yes, and it says nothing about this booking.
      if (new_booking.status = 'pending_sync' and (each.state = 'live' or (
            each.uuid <> all (heard_before) and exists (
              select from public.ggleap_outbox o
              where o.booking_id = each.id and o.op = 'create_booking' and o.create_tried
            ))))
         or (same_place and each.state = 'live') then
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
  where (g.starts_at >= p_from and g.starts_at < p_to and g.uuid <> all (p_seen)
         and g.synced_at <= p_at)
     or g.ends_at < p_at - interval '7 days';
  -- Nobody has to settle what is over.
  update public.sync_conflicts c set resolved_at = p_at
  where c.resolved_at is null and not exists (
    select from public.gg_bookings g
    where g.uuid = c.gg_booking_uuid and g.state = 'live' and g.ends_at > p_at
  );

  -- The last look for the requests whose time was up before we asked, and it found nothing.
  for each in
    select b.id from public.bookings b
    where b.status = 'requested' and b.request_expires_at <= p_at
      and b.starts_at >= p_from and b.starts_at < p_to
    order by b.id
  loop
    perform private.end_request(each.id, 'expired', null, p_at);
  end loop;

  update private.booking_sync s
  set near_at = case when p_near then p_at else s.near_at end,
      far_at = case when p_far_next is not null then p_at else s.far_at end,
      far_next = coalesce(p_far_next, s.far_next)
  where s.id = 1;
  return missing;
end;
$$;

-- ---------------------------------------------------------------------------
-- The admin page. Phones are read by staff only, so the check is in here too.
-- ---------------------------------------------------------------------------
create function private.requests_page(p_at timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with requests as (
    select b as booking, b.id, b.status, b.request_expires_at, seats.labels, seats.zone,
           coalesce(b.decided_at, b.cancelled_at) as decided_at,
           jsonb_build_object(
             'id', b.id, 'code', b.code, 'customer_name', b.customer_name,
             'starts_at', b.starts_at, 'ends_at', b.ends_at
           ) as base,
           seats.stations
    from public.bookings b
    cross join lateral (
      select jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label) order by s.id collate "C")
               as stations,
             jsonb_agg(s.label order by s.id collate "C") as labels,
             -- More than one only when somebody picked seats in two rooms.
             jsonb_build_object(
               'ar', string_agg(distinct z.name_ar, ' + '), 'en', string_agg(distinct z.name_en, ' + ')
             ) as zone
      from public.stations s join public.zones z on z.id = s.zone_id
      where s.id = any (b.station_ids)
    ) seats
    where b.request_expires_at is not null
      and (b.status = 'requested'
           or coalesce(b.decided_at, b.cancelled_at) > p_at - interval '24 hours')
  ),
  recent as (
    select r.*, p.full_name from requests r
    left join public.profiles p on p.id = (r.booking).decided_by
    where r.status <> 'requested'
    order by r.decided_at desc, r.id
    limit 20
  )
  select jsonb_build_object(
    'as_of', p_at,
    'utc_offset_minutes', (select s.utc_offset_override_minutes from public.settings s),
    'waiting', (
      select coalesce(jsonb_agg(r.base || jsonb_build_object(
        'customer_phone', (r.booking).customer_phone,
        -- Never for a request without an account, whoever has that number.
        'phone_verified', exists (
          select from public.profiles p
          where p.id = (r.booking).profile_id and p.deleted_at is null
            and p.phone_verified_at is not null and p.phone_e164 = (r.booking).customer_phone
        ),
        'device', (r.booking).device, 'stations', r.stations, 'zone', r.zone,
        'controllers', (r.booking).controllers, 'requested_at', (r.booking).created_at,
        'expires_at', r.request_expires_at,
        'lookalike', q.lookalike,
        'clash', q.lookalike is null and exists (select from private.others_in_ggleap(r.booking))
      ) order by r.request_expires_at, r.id), '[]')
      from requests r
      cross join lateral (
        select min(l::text) as lookalike from private.lookalikes(r.booking) as l
      ) q
      where r.status = 'requested'
    ),
    'recent', (
      select coalesce(jsonb_agg(r.base || jsonb_build_object(
        'station_labels', r.labels,
        'outcome', case r.status
          when 'pending_sync' then 'sending'
          when 'checked_in' then 'confirmed' when 'completed' then 'confirmed'
          when 'no_show' then 'confirmed' else r.status::text end,
        'refusal_reason', (r.booking).refusal_reason, 'decided_by', r.full_name,
        'in_ggleap', (r.booking).confirmed_in_ggleap, 'decided_at', r.decided_at
      ) order by r.decided_at desc, r.id), '[]')
      from recent r
    )
  );
$$;

create function public.requests_page()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_staff() then
    raise exception 'only staff see the requests' using errcode = 'insufficient_privilege';
  end if;
  return private.requests_page(now());
end;
$$;

grant execute on function
  public.decide_request(uuid, text, public.request_refusal, text, text, uuid),
  public.requests_page()
to authenticated;
grant execute on function
  public.request_look(uuid, timestamptz),
  public.end_expired_requests(timestamptz),
  public.booking_sync_context(timestamptz)
to service_role;
