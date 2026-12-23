-- Starting data. Safe to run again: rows that exist are left alone, so an owner's edits survive.
-- Hosted projects do not run this file by themselves.

insert into public.zones (id, device, tier, floor, name_ar, name_en, whole_room) values
  ('pc-regular',  'pc',  'regular', 0, 'PC عادي',        'PC',            false),
  ('pc-vip-1',    'pc',  'vip',     0, 'غرفة VIP 1',     'VIP room 1',    true),
  ('pc-vip-2',    'pc',  'vip',     0, 'غرفة VIP 2',     'VIP room 2',    true),
  ('ps5-regular', 'ps5', 'regular', 0, 'PS5 عادي',       'PS5',           false),
  ('ps5-vip-1',   'ps5', 'vip',     1, 'غرفة PS5 VIP 1', 'VIP PS5 room 1', false),
  ('ps5-vip-2',   'ps5', 'vip',     1, 'غرفة PS5 VIP 2', 'VIP PS5 room 2', false),
  ('racing',      'race', 'regular', 0, 'سباق', 'Steering wheel (racing)', false)
on conflict (id) do nothing;

-- PCs: 01 to 14 regular, 15 to 24 in VIP room 1, 25 to 34 in VIP room 2.
insert into public.stations (id, label, zone_id, device)
select
  'pc-' || lpad(n::text, 2, '0'),
  lpad(n::text, 2, '0'),
  case when n <= 14 then 'pc-regular' when n <= 24 then 'pc-vip-1' else 'pc-vip-2' end,
  'pc'
from generate_series(1, 34) as n
on conflict (id) do nothing;

-- PS5s: P1 to P5 on the ground floor, P6 and P7 in the VIP rooms upstairs.
insert into public.stations (id, label, zone_id, device)
select
  'ps-' || n,
  'P' || n,
  case when n <= 5 then 'ps5-regular' when n = 6 then 'ps5-vip-1' else 'ps5-vip-2' end,
  'ps5'
from generate_series(1, 7) as n
on conflict (id) do nothing;

-- R1 is a single steering-wheel station, linked to a PS4 console.
insert into public.stations (id, label, zone_id, device)
values ('race-1', 'R1', 'racing', 'race')
on conflict (id) do nothing;

-- Every rule starts at its column's default.
insert into public.settings (id) values (1) on conflict (id) do nothing;

insert into public.opening_hours (weekday, opens, closes)
select weekday, '12:00', '02:00' from generate_series(0, 6) as weekday
on conflict (weekday) do nothing;
