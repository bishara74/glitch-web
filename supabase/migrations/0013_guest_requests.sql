-- T-030 · Booking without signing in.
--
-- A customer is the signed-in account, or the browser: a random secret in a cookie, of which only a
-- keyed hash comes here. Never the phone they typed, which nobody has proven. It is contact data for
-- staff, and nothing here looks it up, locks it, counts it or compares it when a request is made.
--
-- Locks, in this order: the idempotency key, the hold key, the customer (account and browser), the
-- address, the stations by id, then the rows.

alter type private.booking_refusal add value 'request_waiting' before 'too_many_bookings';
alter type private.booking_refusal add value 'address_full' after 'too_many_bookings';

alter table public.settings
  -- Browsers without an account that may hold seats or have a request waiting, for each address. Many
  -- customers share one: the center's Wi-Fi, and mobile networks.
  add column max_guests_per_address integer not null default 12
    check (max_guests_per_address between 1 and 1000),
  -- And the seats they hold or wait for there, together.
  add column max_guest_seats_per_address integer not null default 24
    check (max_guest_seats_per_address between 1 and 1000);

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
alter table public.profiles
  -- Typed, not proven. Not unique, because a refusal would tell whose number it is. `phone_e164` stays
  -- for proven numbers and is used first.
  add column contact_phone_e164 text check (contact_phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  -- Whether `whatsapp_opt_in = false` is an answer.
  add column whatsapp_asked boolean not null default false;

create or replace function private.stamp_whatsapp_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not new.whatsapp_opt_in then
    new.whatsapp_opt_in_at := null;
  elsif new.whatsapp_opt_in_at is null then
    new.whatsapp_opt_in_at := now();
  end if;
  if tg_op = 'UPDATE' and new.whatsapp_opt_in is distinct from old.whatsapp_opt_in then
    new.whatsapp_asked := true;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- What only our server's functions reach
-- ---------------------------------------------------------------------------

-- Who sent a booking. Bookings from before this have no row, and were all made with an account.
create table private.booking_senders (
  booking_id  uuid primary key references public.bookings (id) on delete cascade,
  -- Made without an account. `bookings.profile_id` does not say so: it empties with the account.
  guest       boolean not null,
  -- The keyed hash of the browser's secret.
  browser     text check (char_length(browser) between 1 and 100),
  -- The keyed hash of a guest's address, only while the request waits.
  address     text check (char_length(address) between 1 and 100),
  locale      public.app_locale not null,
  -- "Send me the confirmation on WhatsApp". Empty: never asked.
  whatsapp    boolean,
  constraint only_guests_have_an_address check (guest or address is null)
);
create index booking_senders_browser_idx on private.booking_senders (browser);
create index booking_senders_address_idx on private.booking_senders (address)
  where address is not null;
alter table private.booking_senders enable row level security;

-- Who holds seats: one row for each hold key. A row whose hold is over counts for nothing.
create table private.hold_senders (
  hold_key    uuid primary key,
  browser     text not null check (char_length(browser) between 1 and 100),
  profile_id  uuid references public.profiles (id) on delete cascade,
  address     text check (char_length(address) between 1 and 100),
  constraint an_account_or_an_address check ((profile_id is null) = (address is not null))
);
create index hold_senders_browser_idx on private.hold_senders (browser);
create index hold_senders_profile_id_idx on private.hold_senders (profile_id)
  where profile_id is not null;
create index hold_senders_address_idx on private.hold_senders (address) where address is not null;
alter table private.hold_senders enable row level security;

-- The ggLeap account that a customer asked for with a booking.
--
--   waiting -> preparing -> ready | name_taken | failed
--
-- `preparing` from staff's yes. The password is encrypted by our server (login-secret.ts), and is
-- gone in every state that is an end.
create table private.pc_logins (
  booking_id        uuid primary key references public.bookings (id) on delete cascade,
  username          text not null check (username ~ '^[A-Za-z0-9._]{3,20}$'),
  password          text check (char_length(password) between 1 and 2000),
  state             text not null default 'waiting'
    check (state in ('waiting', 'preparing', 'ready', 'name_taken', 'failed')),
  -- A create went out and nobody knows what became of it. Then a name that exists is ours.
  tried             boolean not null default false,
  -- What ggLeap said about the name a moment ago. One turn has one call, so the next one acts on it.
  answer            text check (answer in ('free', 'there')),
  answered_at       timestamptz,
  attempts          integer not null default 0,
  next_attempt_at   timestamptz,
  first_attempt_at  timestamptz,
  give_up_at        timestamptz,
  claim             uuid,
  claimed_until     timestamptz,
  last_error        text check (char_length(last_error) <= 500),
  constraint no_password_after_the_end check (
    (password is not null) = (state in ('waiting', 'preparing'))
  )
);
create index pc_logins_open_idx on private.pc_logins (next_attempt_at)
  where state in ('waiting', 'preparing');
create index pc_logins_username_idx on private.pc_logins (lower(username));
alter table private.pc_logins enable row level security;

-- In the transaction that ends or decides a request, whoever does it.
create function private.follow_booking()
returns trigger
language plpgsql
volatile
set search_path = ''
as $$
begin
  if old.status = 'requested' then
    update private.booking_senders s set address = null
    where s.booking_id = new.id and s.address is not null;
  end if;
  if new.status in ('refused', 'expired', 'cancelled', 'failed', 'no_show') then
    update private.pc_logins l set state = 'failed', password = null
    where l.booking_id = new.id and l.state in ('waiting', 'preparing');
  elsif new.status = 'requested' then
    -- Staff are asked again (`back_to_request`).
    update private.pc_logins l
    set state = 'waiting', next_attempt_at = null, give_up_at = null, answer = null
    where l.booking_id = new.id and l.state = 'preparing';
  elsif old.status = 'requested' then
    update private.pc_logins l set state = 'preparing', next_attempt_at = clock_timestamp()
    where l.booking_id = new.id and l.state = 'waiting';
  end if;
  return null;
end;
$$;
create trigger follow_booking after update of status on public.bookings
  for each row when (new.status is distinct from old.status)
  execute function private.follow_booking();

-- Nothing keeps a password longer than 24 hours after the decision, whatever else is down: the
-- database's own clock runs this every ten minutes, without our server.
create function private.forget_passwords(p_at timestamptz)
returns void
language sql
volatile
set search_path = ''
as $$
  update private.pc_logins l set state = 'failed', password = null
  from public.bookings b
  where b.id = l.booking_id and l.state in ('waiting', 'preparing')
    and (b.decided_at < p_at - interval '23 hours 30 minutes'
         -- Nobody ended it, because the tick is down.
         or (b.status = 'requested' and b.request_expires_at < p_at - interval '1 hour'));
$$;
select cron.schedule('forget-passwords', '*/10 * * * *', 'select private.forget_passwords(now())');

-- ---------------------------------------------------------------------------
-- What a customer may do
-- ---------------------------------------------------------------------------
drop index public.bookings_open_by_phone_idx;

-- Why this customer can't have another booking now, or null. The bookings of the account, and those
-- that this browser made without one; for somebody who is not signed in all bookings of the browser.
-- The caller holds the customer's lock.
create function private.customer_refusal(p_profile_id uuid, p_browser text, p_at timestamptz)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  has_waiting boolean;
  waiting_id uuid;
  open_ones bigint;
begin
  if exists (
    select from public.profiles p where p.id = p_profile_id and p.booking_paused_until > p_at
  ) then
    return private.refusal('customer_paused');
  end if;

  with mine as (
    select b.id, true as may_open from public.bookings b where b.profile_id = p_profile_id
    union
    -- The page of a request that was made with an account opens for that account only.
    select s.booking_id, s.guest from private.booking_senders s
    where s.browser = p_browser and (s.guest or p_profile_id is null)
  ),
  each as (
    select b.id, m.may_open, b.created_at,
           b.status = 'requested' and b.request_expires_at > p_at as waits
    from mine m join public.bookings b on b.id = m.id
    where b.status in ('requested', 'pending_sync', 'confirmed', 'checked_in') and b.ends_at > p_at
  )
  select count(distinct e.id), coalesce(bool_or(e.waits), false),
         (array_agg(e.id order by e.created_at desc) filter (where e.waits and e.may_open))[1]
  into open_ones, has_waiting, waiting_id
  from each e;

  if has_waiting then
    return private.refusal('request_waiting')
      || jsonb_strip_nulls(jsonb_build_object('waiting_id', waiting_id));
  end if;
  if open_ones >= (select s.max_active_bookings from public.settings s) then
    return private.refusal('too_many_bookings');
  end if;
  return null;
end;
$$;

-- Whether this choice of `p_seats` seats does not fit on this address any more: too many guests, or
-- too many seats of guests. A browser with a place keeps it, also on another address, for as many
-- seats as it holds. Of its own only the new choice counts. The caller holds the address's lock.
create function private.address_is_full(
  p_browser text, p_address text, p_seats integer, p_at timestamptz
)
returns boolean
language sql
stable
set search_path = ''
as $$
  with places as (
    select h.browser, h.address, held.seats
    from private.hold_senders h
    cross join lateral (
      select count(*) as seats from public.station_occupancy o
      where o.hold_key = h.hold_key and o.expires_at > p_at
    ) held
    where h.address is not null and (h.address = p_address or h.browser = p_browser)
      and held.seats > 0
    union all
    select s.browser, s.address, cardinality(b.station_ids) from private.booking_senders s
    join public.bookings b on b.id = s.booking_id
    where s.guest and (s.address = p_address or s.browser = p_browser)
      and b.status = 'requested' and b.request_expires_at > p_at
  ),
  now_there as (
    select
      coalesce(sum(p.seats) filter (where p.browser = p_browser), 0) as own_seats,
      count(distinct p.browser)
        filter (where p.browser <> p_browser and p.address = p_address) as other_guests,
      coalesce(sum(p.seats)
        filter (where p.browser <> p_browser and p.address = p_address), 0) as other_seats
    from places p
  )
  select (n.own_seats = 0 and n.other_guests >= s.max_guests_per_address)
      or (n.own_seats < p_seats and n.other_seats + p_seats > s.max_guest_seats_per_address)
  from now_there n, public.settings s;
$$;

-- Everything of one customer takes turns, or two at the same moment would both be the last allowed.
create function private.lock_customer(p_profile_id uuid, p_browser text, p_address text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  who text;
begin
  for who in
    select each.who from unnest(array[p_profile_id::text, p_browser]) as each (who)
    where each.who is not null
    -- By what is really locked: two texts can have one hash.
    order by hashtext(each.who)
  loop
    perform private.lock_key('customer', who);
  end loop;
  if p_profile_id is null and p_address is not null then
    perform private.lock_key('address', p_address);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Holding. One hold for each key, which our server makes from the browser's secret, and one for each
-- account.
-- ---------------------------------------------------------------------------
drop function public.hold_stations(uuid, text[], timestamptz, timestamptz);
drop function private.hold_stations(uuid, text[], timestamptz, timestamptz, timestamptz);

create function private.hold_stations(
  p_hold_key uuid, p_station_ids text[], p_starts_at timestamptz, p_ends_at timestamptz,
  p_at timestamptz default null, p_browser text default null, p_profile_id uuid default null,
  p_address text default null
)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  ids constant text[] := private.clean_station_ids(p_station_ids);
  locked text[];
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
  perform private.lock_customer(p_profile_id, p_browser, p_address);
  -- With those that the account holds from another browser.
  locked := ids || array(
    select o.station_id from private.hold_senders h
    join public.station_occupancy o on o.hold_key = h.hold_key
    where h.profile_id = p_profile_id
  );
  perform private.lock_stations(locked, p_hold_key);
  now_at := coalesce(p_at, clock_timestamp());

  refused := private.customer_refusal(p_profile_id, p_browser, now_at);
  if refused is not null then return refused; end if;
  if p_profile_id is null and p_address is not null
     and private.address_is_full(p_browser, p_address, cardinality(ids), now_at) then
    return private.refusal('address_full');
  end if;

  ends_hold := now_at + rules.hold_minutes * interval '1 minute';
  begin
    delete from public.station_occupancy o using private.hold_senders h
    where h.profile_id = p_profile_id and h.hold_key <> p_hold_key and o.hold_key = h.hold_key
      and o.station_id = any (locked);
    refused := private.choice_refusal(now_at, ids, p_starts_at, p_ends_at, p_hold_key);
    -- Also puts back the account's other hold.
    if refused is not null then raise exception using errcode = 'GL001'; end if;

    delete from public.station_occupancy o
    where o.hold_key = p_hold_key
       or (o.kind = 'hold' and o.station_id = any (ids) and o.expires_at <= now_at);
    insert into public.station_occupancy (station_id, during, kind, hold_key, expires_at)
    select id, tstzrange(p_starts_at, p_ends_at), 'hold', p_hold_key, ends_hold
    from unnest(ids) as id;
    if p_browser is not null then
      insert into private.hold_senders as h (hold_key, browser, profile_id, address)
      values (p_hold_key, p_browser, p_profile_id,
              case when p_profile_id is null then p_address end)
      on conflict (hold_key) do update
      set browser = excluded.browser, profile_id = excluded.profile_id, address = excluded.address;
    end if;
  exception
    when sqlstate 'GL001' then
      return refused;
    when exclusion_violation then
      -- Somebody wrote without taking the locks. The old hold is back.
      return private.refusal('station_taken', ids);
  end;
  return jsonb_build_object('ok', true, 'expires_at', ends_hold);
end;
$$;

create function public.hold_stations(
  p_hold_key uuid,
  p_station_ids text[],
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_browser text,
  p_profile_id uuid default null,
  -- Needed without an account, and ignored with one.
  p_address text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_browser is null or (p_profile_id is null and p_address is null) then
    raise exception 'nobody knows who holds this' using errcode = 'null_value_not_allowed';
  end if;
  return private.hold_stations(
    p_hold_key, p_station_ids, p_starts_at, p_ends_at, null, p_browser, p_profile_id, p_address
  );
end;
$$;

create function public.release_hold(p_hold_key uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_key(p_hold_key, 'the hold key');
  perform private.lock_key('hold', p_hold_key::text);
  perform private.lock_stations('{}', p_hold_key);
  delete from public.station_occupancy o where o.hold_key = p_hold_key;
  delete from private.hold_senders h where h.hold_key = p_hold_key;
end;
$$;

-- As in 0007_bookings.sql, and the addresses of holds that are over go too.
create or replace function public.delete_expired_holds()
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
  delete from private.hold_senders
  where hold_key in (
    select h.hold_key from private.hold_senders h
    where not exists (select from public.station_occupancy o where o.hold_key = h.hold_key)
    for update skip locked
  );
  return deleted;
end;
$$;

-- ---------------------------------------------------------------------------
-- Booking. As in 0010_booking_requests.sql, but for who the customer is, and with what the details
-- screen adds.
-- ---------------------------------------------------------------------------
drop function public.book_stations(
  uuid, text[], timestamptz, timestamptz, text, text, uuid, integer, uuid
);
drop function private.book_stations(
  uuid, text[], timestamptz, timestamptz, text, text, uuid, integer, uuid, timestamptz
);

create function private.book_stations(
  p_idempotency_key uuid, p_station_ids text[], p_starts_at timestamptz, p_ends_at timestamptz,
  p_customer_name text, p_customer_phone text, p_profile_id uuid, p_controllers integer,
  p_hold_key uuid, p_at timestamptz default null, p_browser text default null,
  p_address text default null, p_locale public.app_locale default 'ar',
  p_whatsapp boolean default null, p_username text default null, p_password text default null,
  p_save_details boolean default false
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
  request constant text := encode(sha256(convert_to((jsonb_build_array(
    ids, extract(epoch from p_starts_at), extract(epoch from p_ends_at), customer, p_customer_phone,
    p_profile_id, p_controllers
    -- With an account it stays as it was, so that keys from before this still match.
  ) || case when p_profile_id is null and p_browser is not null
       then jsonb_build_array(p_browser) else '[]' end)::text, 'UTF8')), 'hex');
  rules public.settings;
  now_at timestamptz;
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
  perform private.lock_customer(p_profile_id, p_browser, p_address);
  -- A request that ended keeps neither its seats nor its place in the count below. When there is one,
  -- this locks all stations, and so it comes before ours.
  perform public.end_expired_requests(p_at);
  perform private.lock_stations(ids, p_hold_key);
  now_at := coalesce(p_at, clock_timestamp());

  refused := private.customer_refusal(p_profile_id, p_browser, now_at);
  if refused is not null then return refused; end if;
  if p_profile_id is null and p_address is not null
     and private.address_is_full(p_browser, p_address, cardinality(ids), now_at) then
    return private.refusal('address_full');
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

    delete from private.hold_senders h where h.hold_key = p_hold_key;
    insert into private.booking_senders (booking_id, guest, browser, address, locale, whatsapp)
    values (booking.id, p_profile_id is null, p_browser,
            case when p_profile_id is null then p_address end, p_locale, p_whatsapp);
    if p_username is not null then
      insert into private.pc_logins (booking_id, username, password)
      values (booking.id, p_username, p_password);
    end if;
    if p_save_details then
      -- Only ever the account that is signed in. That the number belongs to another profile too is
      -- nobody's to know.
      update public.profiles p
      set full_name = customer, contact_phone_e164 = p_customer_phone,
          whatsapp_opt_in = coalesce(p_whatsapp, p.whatsapp_opt_in),
          whatsapp_asked = p.whatsapp_asked or p_whatsapp is not null
      where p.id = p_profile_id;
    end if;
  exception when exclusion_violation then
    -- Somebody wrote without taking the locks. Nothing of the above is left.
    select coalesce(array_agg(r.station_id order by r.station_id collate "C"), ids) into ids_taken
    from private.station_refusals(now_at, ids, p_starts_at, p_ends_at, p_hold_key) r;
    return private.refusal('station_taken', ids_taken);
  end;
  return private.booking_answer(booking);
end;
$$;

-- `p_save_details`: the name, the phone and the WhatsApp answer also become those of the account.
create function public.book_stations(
  p_idempotency_key uuid,
  p_station_ids text[],
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_customer_name text,
  p_customer_phone text,
  p_profile_id uuid default null,
  p_controllers integer default null,
  p_hold_key uuid default null,
  -- Both are needed without an account. The address is ignored with one.
  p_browser text default null,
  p_address text default null,
  p_locale public.app_locale default 'ar',
  p_whatsapp boolean default null,
  p_username text default null,
  p_password text default null,
  p_save_details boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_profile_id is null and (p_browser is null or p_address is null) then
    raise exception 'nobody knows who books this' using errcode = 'null_value_not_allowed';
  end if;
  return private.book_stations(
    p_idempotency_key, p_station_ids, p_starts_at, p_ends_at, p_customer_name, p_customer_phone,
    p_profile_id, p_controllers, p_hold_key, null, p_browser, p_address, p_locale, p_whatsapp,
    p_username, p_password, p_save_details
  );
end;
$$;

-- The account that was asked for with a booking. Null until staff said yes.
create function private.shown_login(p_booking public.bookings)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('username', l.username, 'state', l.state)
  from private.pc_logins l
  where l.booking_id = p_booking.id
    and p_booking.status in ('pending_sync', 'confirmed', 'checked_in', 'completed', 'no_show');
$$;

-- One booking, by its id or its idempotency key, for the account it was made with, or for the browser
-- that made it without one. Null for everybody else, as for one that does not exist.
create function public.own_booking(
  p_profile_id uuid, p_browser text, p_id uuid default null, p_idempotency_key uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id, 'code', b.code, 'status', b.status, 'refusal_reason', b.refusal_reason,
    'device', b.device, 'station_ids', b.station_ids, 'starts_at', b.starts_at,
    'ends_at', b.ends_at, 'controllers', b.controllers,
    'request_expires_at', b.request_expires_at,
    'login', private.shown_login(b)
  )
  from public.bookings b left join private.booking_senders s on s.booking_id = b.id
  where (b.id = p_id or b.idempotency_key = p_idempotency_key)
    and (b.profile_id = p_profile_id or (s.guest and s.browser = p_browser));
$$;

-- Whether this browser made a booking with this key for an account that can still sign in, and it is
-- not over. It says no more than that, and once the booking is over not even that.
create function public.sent_signed_in(p_browser text, p_idempotency_key uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select from public.bookings b
    join private.booking_senders s on s.booking_id = b.id
    join public.profiles p on p.id = b.profile_id
    where b.idempotency_key = p_idempotency_key and not s.guest and s.browser = p_browser
      and p.deleted_at is null and b.ends_at > now()
      and b.status in ('requested', 'pending_sync', 'confirmed', 'checked_in')
  );
$$;

-- ---------------------------------------------------------------------------
-- Making the accounts. The booking is in ggLeap by then, and nothing here can change it.
-- ---------------------------------------------------------------------------

-- Whether two bookings are of one customer: the same account, or the same browser.
create function private.is_same_sender(p_one uuid, p_other uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select from public.bookings a
    join public.bookings b on b.id = p_other
    left join private.booking_senders sa on sa.booking_id = a.id
    left join private.booking_senders sb on sb.booking_id = b.id
    where a.id = p_one and (a.profile_id = b.profile_id or sa.browser = sb.browser)
  );
$$;

-- Takes the one account whose turn it is, for one sender alone and one call, or null. The background
-- has ten calls in a minute, and the lists of bookings and the look for a missing one go first: this
-- one is made halfway between two of those lists, and only when nothing else needs the call that is
-- left. The lists are read every minute, and every ten while the center is closed.
create function public.claim_login(p_at timestamptz default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  now_at constant timestamptz := coalesce(p_at, clock_timestamp());
  read_ago constant interval := now_at - (select s.near_at from private.booking_sync s);
  -- A sign-in is one more call. The first call after five minutes makes it.
  token_age constant interval := now_at - (select a.fetched_at from private.gg_auth a);
  task private.pc_logins;
begin
  if read_ago < interval '15 seconds'
     or (read_ago > interval '50 seconds' and read_ago < interval '70 seconds')
     or (read_ago <= interval '50 seconds'
         and (token_age < interval '35 seconds' or token_age > interval '4 minutes 25 seconds'))
     or (read_ago > interval '9 minutes 30 seconds' and read_ago < interval '12 minutes') then
    return null;
  end if;
  if not (select s.sync_enabled from public.settings s) or exists (
    select from public.ggleap_outbox o
    where o.status = 'sending'
       or (o.status = 'queued' and o.next_attempt_at <= now_at + interval '1 minute')
  ) or exists (
    -- Missing in ggLeap: looked up in the next minute, or in this one. One that ggLeap never says
    -- anything clear about does not stop the accounts for ever.
    select from public.bookings b
    where (b.status = 'confirmed' and b.ends_at > now_at
           and (b.ggleap_misses >= 2
                or (b.ggleap_misses = 1 and b.starts_at < now_at + interval '2 days'))
           and b.ggleap_missing_since > now_at - interval '1 hour')
       or (b.cancelled_by = 'ggleap' and b.cancelled_at > now_at - interval '50 seconds')
  ) then
    return null;
  end if;
  -- One call at a time from here to the end, or two could both find that nobody has begun with a name.
  perform private.lock_key('login', '');

  -- This customer has that very name from us already.
  update private.pc_logins l set state = 'ready', password = null, last_error = null
  from public.bookings b
  where b.id = l.booking_id and l.state = 'preparing' and not l.tried
    and b.status in ('confirmed', 'checked_in', 'completed')
    and (l.claimed_until is null or l.claimed_until <= now_at)
    and exists (
      select from private.pc_logins r
      where r.state = 'ready' and lower(r.username) = lower(l.username)
        and private.is_same_sender(l.booking_id, r.booking_id)
    );
  -- Out of time when its turn came: waiting for a turn uses up none of it. One that may have landed
  -- gets a last look.
  update private.pc_logins l set state = 'failed', password = null
  where l.state = 'preparing' and l.give_up_at <= l.next_attempt_at and not l.tried
    and (l.claimed_until is null or l.claimed_until <= now_at);

  select l.* into task
  from private.pc_logins l join public.bookings b on b.id = l.booking_id
  where l.state = 'preparing' and l.next_attempt_at <= now_at
    and (l.claimed_until is null or l.claimed_until <= now_at)
    and b.status in ('confirmed', 'checked_in', 'completed')
    -- Two who want one name take turns, or the second could take the first one's for its own.
    and not exists (
      select from private.pc_logins o
      where o.state = 'preparing' and o.first_attempt_at is not null
        and lower(o.username) = lower(l.username) and o.booking_id <> l.booking_id
        and (l.first_attempt_at is null
             or (o.first_attempt_at, o.booking_id) < (l.first_attempt_at, l.booking_id))
    )
  -- One that has its answer goes on with it, before the answer is old. Then whoever plays first.
  order by (l.answer is not null and l.answered_at > now_at - interval '3 minutes') desc,
           b.starts_at, l.next_attempt_at, l.booking_id
  limit 1
  for update of l skip locked;
  if not found then return null; end if;

  update private.pc_logins l
  set claim = gen_random_uuid(), claimed_until = now_at + interval '45 seconds',
      next_attempt_at = now_at + interval '45 seconds',
      attempts = l.attempts + 1, first_attempt_at = coalesce(l.first_attempt_at, now_at),
      give_up_at = coalesce(l.give_up_at + (now_at - l.next_attempt_at), now_at + interval '30 minutes'),
      answer = case when l.answered_at > now_at - interval '3 minutes' then l.answer end
  where l.booking_id = task.booking_id
  returning * into task;
  return (
    select jsonb_build_object(
      'booking_id', b.id, 'claim', task.claim, 'idempotency_key', b.idempotency_key,
      'username', task.username, 'password', task.password, 'tried', task.tried,
      'answer', task.answer,
      'look_only', now_at >= task.give_up_at,
      'customer_name', b.customer_name, 'customer_phone', b.customer_phone,
      -- Whether the account wants the id of its ggLeap user.
      'wants_id', exists (
        select from public.profiles p
        where p.id = b.profile_id and p.deleted_at is null and p.ggleap_user_uuid is null
      )
    ) from public.bookings b where b.id = task.booking_id
  );
end;
$$;

-- Written down before the create goes out, so that a server that dies does not leave a name behind
-- that nobody knows is ours. False: do not send it, it is over or somebody else's turn.
create function public.login_goes_out(p_booking_id uuid, p_claim uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update private.pc_logins l set tried = true, answer = null
  where l.booking_id = p_booking_id and l.claim = p_claim and l.state = 'preparing';
  return found;
end;
$$;

-- What came of a try:
--   free, there   the name is nobody's, or there and ours: another turn goes on from here
--   made, found   it is there, and ours. `user_uuid` is ggLeap's id, when we know it
--   taken         the name was somebody's before we tried
--   refused       ggLeap does not want it
--   retry         nothing certain. `tried`: a create may have landed. `not_sent`: a limit held it back
create function public.settle_login(
  p_booking_id uuid, p_claim uuid, p_result jsonb, p_at timestamptz default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Seconds after each try. Then every five minutes.
  waits constant integer[] := '{30, 60, 120, 300}';
  now_at constant timestamptz := coalesce(p_at, clock_timestamp());
  result text := p_result ->> 'kind';
  goes_on constant boolean := coalesce(result in ('free', 'there'), false);
  -- No try that failed.
  not_sent constant boolean := goes_on or coalesce((p_result ->> 'not_sent')::boolean, false);
  user_uuid constant uuid := (p_result ->> 'user_uuid')::uuid;
  booking public.bookings;
  task private.pc_logins;
  next_state text;
begin
  if result is null or result not in
     ('free', 'there', 'made', 'found', 'taken', 'refused', 'retry') then
    raise exception 'unknown result' using errcode = 'invalid_parameter_value';
  end if;
  select * into booking from public.bookings b where b.id = p_booking_id for no key update;
  select * into task from private.pc_logins l where l.booking_id = p_booking_id for update;
  if task.booking_id is null or task.claim is distinct from p_claim then return task.state; end if;

  -- Made for another customer while we did not know what became of our own try.
  if result = 'found' and exists (
    select from private.pc_logins r
    where r.state = 'ready' and lower(r.username) = lower(task.username)
      and r.booking_id <> p_booking_id and not private.is_same_sender(p_booking_id, r.booking_id)
  ) then
    result := 'taken';
  end if;

  next_state := case
    when result in ('made', 'found') then 'ready'
    -- The booking ended meanwhile, and its password is gone.
    when task.state <> 'preparing' then task.state
    when result = 'taken' then 'name_taken'
    when result = 'refused' then 'failed'
    when goes_on then 'preparing'
    when now_at >= task.give_up_at + case when not_sent then interval '10 minutes' else interval '0' end
      then 'failed'
    else 'preparing'
  end;
  update private.pc_logins l
  set state = next_state, claim = null, claimed_until = null,
      password = case when next_state in ('waiting', 'preparing') then l.password end,
      tried = case when result = 'retry' then coalesce((p_result ->> 'tried')::boolean, false)
              else l.tried end,
      answer = case when goes_on then result end, answered_at = now_at,
      attempts = l.attempts - not_sent::integer,
      next_attempt_at = case when goes_on and next_state = 'preparing' then now_at
        when next_state = 'preparing' then greatest(
        now_at + make_interval(secs => waits[least(greatest(l.attempts - not_sent::integer, 1), 4)]),
        (p_result ->> 'retry_at')::timestamptz
      ) end,
      last_error = left(p_result ->> 'error', 500)
  where l.booking_id = p_booking_id;

  if next_state = 'ready' and user_uuid is not null and booking.profile_id is not null then
    begin
      update public.profiles p set ggleap_user_uuid = user_uuid, ggleap_username = task.username
      where p.id = booking.profile_id and p.deleted_at is null and p.ggleap_user_uuid is null;
    exception when unique_violation then
      null; -- Another profile has that user. It keeps it.
    end;
  end if;
  return next_state;
end;
$$;

-- ---------------------------------------------------------------------------
-- The admin page: with what a WhatsApp message needs, a pause, and the ggLeap account
-- ---------------------------------------------------------------------------
create or replace function private.requests_page(p_at timestamptz)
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
             'starts_at', b.starts_at, 'ends_at', b.ends_at,
             'customer_phone', b.customer_phone, 'customer_locale', coalesce(w.locale, 'ar'),
             'whatsapp_opt_in', w.whatsapp
           ) as base,
           seats.stations
    from public.bookings b
    left join private.booking_senders w on w.booking_id = b.id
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
        -- The account that booked, or the one whose number this is. For staff: the customer never
        -- hears it.
        'paused_until', (
          select max(p.booking_paused_until) from public.profiles p
          where p.booking_paused_until > p_at and p.deleted_at is null
            and (p.id = (r.booking).profile_id or p.phone_e164 = (r.booking).customer_phone)
        ),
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
        'login', private.shown_login(r.booking) ->> 'state',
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

grant execute on function
  public.hold_stations(uuid, text[], timestamptz, timestamptz, text, uuid, text),
  public.release_hold(uuid),
  public.book_stations(
    uuid, text[], timestamptz, timestamptz, text, text, uuid, integer, uuid, text, text,
    public.app_locale, boolean, text, text, boolean
  ),
  public.own_booking(uuid, text, uuid, uuid),
  public.sent_signed_in(text, uuid),
  public.claim_login(timestamptz),
  public.login_goes_out(uuid, uuid),
  public.settle_login(uuid, uuid, jsonb, timestamptz)
to service_role;
