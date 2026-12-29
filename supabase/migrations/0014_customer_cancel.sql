-- T-032 · My bookings, and cancelling one of them.
--
-- A customer cancels what `own_booking` shows them: the bookings of the account, and those that this
-- browser made without one. Phones are contact data, and nothing here compares them.

-- The one rule of whose booking it is, for reading and for cancelling. Never null.
create function private.is_own_booking(p_booking public.bookings, p_profile_id uuid, p_browser text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select from public.profiles p
    where p.id = p_profile_id and p.id = p_booking.profile_id and p.deleted_at is null
  ) or exists (
    select from private.booking_senders s
    where s.booking_id = p_booking.id and s.guest and s.browser = p_browser
  );
$$;

-- Whether the customer can cancel it now, and the last moment for one that staff said yes to. The
-- one rule for what a page says and for what `cancel_booking` does. `open`, `too_late` or `closed`.
create function private.customer_cancel(
  p_booking public.bookings, p_cutoff_minutes integer, p_at timestamptz
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
    when p_booking.status not in ('requested', 'pending_sync', 'confirmed')
         or p_booking.ends_at <= p_at
      then jsonb_build_object('state', 'closed', 'until', null)
    -- A request can be withdrawn at any time.
    when p_booking.status = 'requested' then jsonb_build_object('state', 'open', 'until', null)
    else jsonb_build_object(
      'state', case when p_at > last_moment then 'too_late' else 'open' end, 'until', last_moment
    )
  end
  from (select p_booking.starts_at - p_cutoff_minutes * interval '1 minute') as l (last_moment);
$$;

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------

-- What a customer reads of a booking of theirs. The caller has checked that it is.
create function private.shown_booking(p_booking public.bookings, p_at timestamptz)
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
    'cancel', private.customer_cancel(p_booking, s.cancel_cutoff_minutes, p_at)
  )
  from public.settings s;
$$;

create or replace function public.own_booking(
  p_profile_id uuid, p_browser text, p_id uuid default null, p_idempotency_key uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.shown_booking(b, now())
  from public.bookings b
  where (b.id = p_id or b.idempotency_key = p_idempotency_key)
    and private.is_own_booking(b, p_profile_id, p_browser);
$$;

-- All bookings that `own_booking` would show, in one answer: what is still to come, soonest first,
-- and the 50 latest of the rest.
create function private.own_bookings(p_profile_id uuid, p_browser text, p_at timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with mine as materialized (
    -- By the two indexes. `is_own_booking` decides.
    select b as booking, b.id, b.starts_at,
           b.status in ('requested', 'pending_sync', 'confirmed', 'checked_in')
             and b.ends_at > p_at as is_upcoming
    from public.bookings b
    where b.id in (
        select o.id from public.bookings o where o.profile_id = p_profile_id
        union all
        select s.booking_id from private.booking_senders s where s.guest and s.browser = p_browser
      )
      and private.is_own_booking(b, p_profile_id, p_browser)
  ),
  past as (
    select * from mine m where not m.is_upcoming order by m.starts_at desc, m.id desc limit 50
  )
  select jsonb_build_object(
    'cutoff_minutes', (select s.cancel_cutoff_minutes from public.settings s),
    'upcoming', (
      select coalesce(
        jsonb_agg(private.shown_booking(m.booking, p_at) order by m.starts_at, m.id), '[]'
      )
      from mine m where m.is_upcoming
    ),
    'past', (
      select coalesce(
        jsonb_agg(private.shown_booking(p.booking, p_at) order by p.starts_at desc, p.id desc), '[]'
      )
      from past p
    )
  );
$$;

create function public.own_bookings(p_profile_id uuid, p_browser text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.own_bookings(p_profile_id, p_browser, now());
$$;

-- ---------------------------------------------------------------------------
-- Cancelling
-- ---------------------------------------------------------------------------
drop function public.cancel_booking(uuid, text, uuid, text);
drop function private.cancel_booking(uuid, text, uuid, text, timestamptz);

-- `p_actor` is the account that is signed in, and `p_browser` the mark of the browser. A customer
-- needs one of them, and staff only the first.
create function private.cancel_booking(
  p_booking_id uuid, p_by text, p_actor uuid, p_browser text, p_reason text,
  p_at timestamptz default null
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
  can_cancel text;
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
  if p_by = 'customer' and not private.is_own_booking(booking, p_actor, p_browser) then
    return private.refusal('not_found');
  end if;

  if booking.status = 'cancelled' then return private.booking_answer(booking); end if;

  select * into strict rules from public.settings;
  now_at := coalesce(p_at, clock_timestamp());
  if p_by = 'customer' then
    can_cancel := private.customer_cancel(booking, rules.cancel_cutoff_minutes, now_at) ->> 'state';
    if can_cancel = 'too_late' then return private.refusal('too_late'); end if;
    if can_cancel is distinct from 'open' then return private.refusal('not_cancellable'); end if;
  -- Staff refuse a request with `decide_request`, which writes down who did.
  elsif booking.status not in ('pending_sync', 'confirmed', 'checked_in')
        or booking.ends_at <= now_at then
    return private.refusal('not_cancellable');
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

create function public.cancel_booking(
  p_booking_id uuid,
  p_by text,
  p_actor uuid default null,
  p_browser text default null,
  p_reason text default null
)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select private.cancel_booking(p_booking_id, p_by, p_actor, p_browser, p_reason);
$$;

grant execute on function
  public.own_bookings(uuid, text),
  public.cancel_booking(uuid, text, uuid, text, text)
to service_role;
