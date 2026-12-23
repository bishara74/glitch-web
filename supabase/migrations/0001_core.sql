-- T-006 · Core tables, roles and access rules.
--
-- Two locks on every table: grants say which roles and columns, Row Level Security says which rows.
-- `anon` is a visitor. `authenticated` is anyone signed in, so customers, staff and owners share its
-- grants, and only the policies tell them apart. `service_role` is our server code; it bypasses RLS.

-- ---------------------------------------------------------------------------
-- Nothing is reachable until it is granted. Supabase projects differ in this default, so set it here.
-- It holds for every later migration too: each new table and function needs its own grants.
-- ---------------------------------------------------------------------------
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role;
alter default privileges for role postgres
  revoke execute on functions from public;

-- Not exposed through the Data API. Signed-in users may enter it only to run the role checks.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.user_role as enum ('customer', 'staff', 'owner');
create type public.app_locale as enum ('ar', 'en');
create type public.device_kind as enum ('pc', 'ps5');
create type public.zone_tier as enum ('regular', 'vip');

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id                    uuid primary key references auth.users (id) on delete cascade,
  full_name             text check (char_length(full_name) <= 100 and btrim(full_name) <> ''),
  phone_e164            text unique check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  phone_verified_at     timestamptz,
  whatsapp_e164         text check (whatsapp_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  whatsapp_opt_in       boolean not null default false,
  whatsapp_opt_in_at    timestamptz,
  locale                public.app_locale not null default 'ar',
  role                  public.user_role not null default 'customer',
  ggleap_user_uuid      uuid unique,
  ggleap_username       text,
  ggleap_employee_uuid  uuid,
  -- Gets its foreign key when the `levels` table is added.
  level_id              smallint not null default 1 check (level_id between 1 and 5),
  lifetime_coins        integer not null default 0 check (lifetime_coins >= 0),
  booking_paused_until  timestamptz,
  deleted_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint whatsapp_consent_has_a_time check (whatsapp_opt_in = (whatsapp_opt_in_at is not null))
);

-- The database stamps the consent time, so a customer cannot choose it.
create function private.stamp_whatsapp_consent()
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
  return new;
end;
$$;

create trigger set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger stamp_whatsapp_consent before insert or update on public.profiles
  for each row execute function private.stamp_whatsapp_consent();

-- One profile per sign-in account. Only the display name is taken from the metadata, because the
-- person can edit it: never a role. An error here would block the sign-up, so nothing in it can fail
-- on odd input. The phone is left to the phone sign-in task: a clash on the unique number would.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    left(coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'name'), '')
    ), 100)
  );
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Role checks. They read `profiles`, never the token, so a changed role counts at once.
-- `security definer` lets a policy on `profiles` use them without looping back into itself.
-- ---------------------------------------------------------------------------
create function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('staff', 'owner') and deleted_at is null
  );
$$;

create function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'owner' and deleted_at is null
  );
$$;

grant execute on function private.is_staff(), private.is_owner() to authenticated;

-- How an owner changes a role. Not a column grant: customers and owners share `authenticated`, so a
-- grant on `role` would leave one policy between a customer and the owner's rights.
create function public.set_profile_role(profile_id uuid, new_role public.user_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Role changes take turns. Two owners demoting each other would otherwise both pass the checks
  -- below; the one who waits here is checked again afterwards, against the new roles.
  perform 1 from public.profiles where role = 'owner' order by id for no key update;

  if not private.is_owner() then
    raise exception 'only an owner can change roles' using errcode = 'insufficient_privilege';
  end if;
  if new_role <> 'owner' and not exists (
    select 1 from public.profiles
    where role = 'owner' and deleted_at is null and id <> profile_id
  ) then
    raise exception 'the last owner must stay an owner' using errcode = 'restrict_violation';
  end if;
  update public.profiles set role = new_role where id = profile_id;
  if not found then
    raise exception 'no such profile' using errcode = 'no_data_found';
  end if;
end;
$$;

grant execute on function public.set_profile_role(uuid, public.user_role) to authenticated;

alter table public.profiles enable row level security;

create policy "Own profile, or any for staff" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_staff()));

create policy "Own profile while it is active" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and deleted_at is null)
  with check (id = (select auth.uid()));

grant select on public.profiles to authenticated;
grant update (full_name, locale, whatsapp_opt_in) on public.profiles to authenticated;
grant select, insert, update, delete on public.profiles to service_role;

-- ---------------------------------------------------------------------------
-- zones and stations
-- ---------------------------------------------------------------------------
create table public.zones (
  id          text primary key,
  device      public.device_kind not null,
  tier        public.zone_tier not null,
  floor       smallint not null check (floor in (0, 1)),
  name_ar     text not null,
  name_en     text not null,
  -- True where picking every seat counts as booking the room.
  whole_room  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, device)
);

create table public.stations (
  id                  text primary key,
  label               text not null unique,
  zone_id             text not null,
  device              public.device_kind not null,
  ggleap_device_uuid  uuid unique,
  active              boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- Both columns, so a PC can never sit in a PS5 zone.
  foreign key (zone_id, device) references public.zones (id, device)
);

create index stations_zone_id_device_idx on public.stations (zone_id, device);

create trigger set_updated_at before update on public.zones
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.stations
  for each row execute function private.set_updated_at();

alter table public.zones enable row level security;
alter table public.stations enable row level security;

create policy "Everyone reads" on public.zones for select to anon, authenticated using (true);
create policy "Owners edit" on public.zones for update to authenticated
  using ((select private.is_owner())) with check ((select private.is_owner()));

create policy "Everyone reads" on public.stations for select to anon, authenticated using (true);
create policy "Owners edit" on public.stations for update to authenticated
  using ((select private.is_owner())) with check ((select private.is_owner()));

-- The map is drawn from these ids, so owners edit the rows but never add, delete or renumber them.
grant select on public.zones, public.stations to anon, authenticated;
grant update (device, tier, floor, name_ar, name_en, whole_room) on public.zones to authenticated;
grant update (label, zone_id, device, ggleap_device_uuid, active) on public.stations to authenticated;
grant select, insert, update, delete on public.zones, public.stations to service_role;

-- ---------------------------------------------------------------------------
-- settings: one row, one typed column per booking rule
-- ---------------------------------------------------------------------------
create table public.settings (
  id                            smallint primary key default 1 check (id = 1),
  min_booking_minutes           integer not null default 60 check (min_booking_minutes > 0),
  max_booking_minutes           integer not null default 360,
  slot_step_minutes             integer not null default 60 check (slot_step_minutes > 0),
  -- Today counts as the first day.
  booking_horizon_days          integer not null default 7 check (booking_horizon_days > 0),
  lead_time_minutes             integer not null default 10 check (lead_time_minutes >= 0),
  cancel_cutoff_minutes         integer not null default 45 check (cancel_cutoff_minutes >= 0),
  no_show_minutes               integer not null default 15 check (no_show_minutes > 0),
  reminder_minutes_before       integer not null default 60 check (reminder_minutes_before > 0),
  push_starting_minutes_before  integer not null default 10 check (push_starting_minutes_before > 0),
  hold_minutes                  integer not null default 10 check (hold_minutes > 0),
  max_stations_per_booking      integer not null default 10 check (max_stations_per_booking > 0),
  max_active_bookings           integer not null default 2 check (max_active_bookings > 0),
  walkin_buffer_minutes         integer not null default 60 check (walkin_buffer_minutes >= 0),
  strikes_enabled               boolean not null default false,
  strike_limit                  integer not null default 3 check (strike_limit > 0),
  strike_window_days            integer not null default 30 check (strike_window_days > 0),
  strike_pause_days             integer not null default 7 check (strike_pause_days > 0),
  low_balance_threshold_ils     numeric(8, 2) not null default 10 check (low_balance_threshold_ils >= 0),
  show_price_estimate           boolean not null default true,
  booking_enabled               boolean not null default true,
  whatsapp_enabled              boolean not null default true,
  push_enabled                  boolean not null default true,
  sync_enabled                  boolean not null default true,
  -- Empty: use the time zone data. Set: force this offset for Asia/Hebron.
  utc_offset_override_minutes   integer check (utc_offset_override_minutes between -720 and 840),
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now(),
  constraint longest_is_not_below_shortest check (max_booking_minutes >= min_booking_minutes)
);

create trigger set_updated_at before update on public.settings
  for each row execute function private.set_updated_at();

alter table public.settings enable row level security;

create policy "Staff read" on public.settings for select to authenticated
  using ((select private.is_staff()));
create policy "Owners edit" on public.settings for update to authenticated
  using ((select private.is_owner())) with check ((select private.is_owner()));

grant select, update on public.settings to authenticated;
grant select, insert, update, delete on public.settings to service_role;

-- What the booking page needs. This view runs with its owner's rights on purpose (Supabase's advisor
-- will flag it): customers and staff share one database role, so with `security_invoker` customers
-- would need the row itself, hidden columns included. Read-only by its grants.
create view public.settings_public as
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
  utc_offset_override_minutes
from public.settings;

grant select on public.settings_public to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- opening hours and closures
-- ---------------------------------------------------------------------------
create table public.opening_hours (
  -- 0 is Sunday, as in Postgres `extract(dow)` and JavaScript `getDay()`.
  weekday     smallint primary key check (weekday between 0 and 6),
  opens       time not null,
  -- Earlier than `opens` means after midnight, on the next day.
  closes      time not null,
  closed      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint opens_and_closes_differ check (opens <> closes)
);

create table public.closures (
  date        date primary key,
  reason      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on column public.closures.reason is 'Anyone can read this. No private notes.';

create trigger set_updated_at before update on public.opening_hours
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.closures
  for each row execute function private.set_updated_at();

alter table public.opening_hours enable row level security;
alter table public.closures enable row level security;

create policy "Everyone reads" on public.opening_hours for select to anon, authenticated using (true);
create policy "Owners edit" on public.opening_hours for update to authenticated
  using ((select private.is_owner())) with check ((select private.is_owner()));

create policy "Everyone reads" on public.closures for select to anon, authenticated using (true);
create policy "Owners add" on public.closures for insert to authenticated
  with check ((select private.is_owner()));
create policy "Owners edit" on public.closures for update to authenticated
  using ((select private.is_owner())) with check ((select private.is_owner()));
create policy "Owners delete" on public.closures for delete to authenticated
  using ((select private.is_owner()));

-- The seven weekdays are fixed; closures come and go.
grant select on public.opening_hours, public.closures to anon, authenticated;
grant update (opens, closes, closed) on public.opening_hours to authenticated;
grant insert (date, reason), update (date, reason), delete on public.closures to authenticated;
grant select, insert, update, delete on public.opening_hours, public.closures to service_role;
