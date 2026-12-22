# GLITCH Web App: Build Plan

2026-11-19 · @Bishara

## Read this first

This plan is built on the locked decisions in the brief. Where a project doc or the canvas disagrees with them, the brief wins and the difference is listed below with the default this plan uses.

**What was read:** all six project docs; the booking canvas (page "Version 2 (19 Nov)": `MainV2`, `DesktopV2`, `MapV2`, including the sheet, sign-up and confirmation states); the design system (`tokens.json`, README, Seat component); the brand book (50 pages); the print pack (README, station sign, XP card, door vinyl); the architect's drawing (`arch.pdf` and the photo).

**What could not be opened:** ggLeap's Swagger reference at admin.ggleap.com is not reachable from this session. Endpoint names come from `GGLEAP-API.md`; field formats stay unverified and are spikes in Phase 0. Rate limits come from ggCircuit's help article (see Sources).

**Conflicts and gaps found**

| # | Where | Issue | Default used in this plan |
|---|---|---|---|
| D1 | Brand book, print pack XP card, `GGLEAP-API.md` points 2 and 4 | They speak of XP computed by our app | Coins only. The app computes no XP. The word on screen is "coins" / "كوينز". The printed XP card needs relabelling before it goes to print. |
| D2 | `FEATURES.md` | Says sign-in with "Google or email" | Google and Facebook only. No email and password. |
| D3 | Canvas sign-up screen | "or fill in your details" reads as an alternative to social sign-in | Sign-in is required. After Google returns, the two buttons become a signed-in row and the divider reads "كمّل معلوماتك" / "Now your details" (section 6, C3). |
| D4 | Canvas map | Stations busy now cannot be picked, and the day and time are chosen only after picking. A customer who wants Friday cannot see Friday's map. | The map shows a reference time window, "now" by default, and follows the day and time chosen in the sheet (section 5.2). |
| D5 | Canvas | No control for booking a whole VIP room | One text button in the sheet, shown only when it applies (section 5.5). Add it to the "Current design" page before Phase 2. |
| D6 | Canvas note "Prices are not shown" vs. the brief's "prices shown and estimated" | The sheet has no price line | The estimate exists in data and admin from day one. The customer-facing line sits behind the setting `show_price_estimate`, off at launch. |
| D7 | Brand book lights XP in amber; the brief limits amber to picked stations, glow and the main action | Level progress would break the amber rule | Progress bars are white on metal. The current level tile carries the amber glow. |
| D8 | Design system README | Says phones stack the floors and the map pinches | Follow Version 2: floors side by side, camera moves only, no custom pinch. |
| D9 | "Free-cancellation window" with no payments | Nothing can be charged for a late cancel | Customers can always cancel before the start. Late cancels and no-shows are counted as strikes for staff to see (section 5.6). |
| D10 | `MapV2` | Stations are HTML buttons that each hold a small SVG, inside a scaled layer; not one big SVG | Keep that structure. It is what gives real focus, labels and 44 px targets. |
| D11 | Door vinyl sample text | Opening hours 12:00 to 02:00 are sample text | Seeded as the default hours. The owner confirms. |
| D12 | ggLeap help article | The included API plan allows 20 requests a minute and 10,000 a day | Polling is designed to use about half of that (section 4.3). |

## 1. Summary

GLITCH gets one installable web app, Arabic first, where a customer picks real seats on the real floor plan and walks in with a confirmed booking. ggLeap keeps running the PCs, consoles, money and coins; our app is everything around a session.

**Who uses it**

- **Customers:** young gamers in Bethlehem, on phones, mostly in Arabic, often booking for the whole group ("الشلة"). A repeat booking is three steps after the seats: Continue, check the time, Book.
- **Staff at the counter:** see who is arriving, block seats for walk-ins, start and stop PS5 sessions, record top-ups.
- **Owners:** change every price, rule, level and reward without touching code.

**What it is not:** it never runs on the gaming PCs (ggLeap client only), takes no online payment or deposit, and holds no debt rules.

**What ships at launch and what waits**

| Area | At launch (MVP) | Later |
|---|---|---|
| Booking | Version 2 map (both floors, filters, VIP effect), PCs seat by seat, whole VIP room, PS5 per console with 1 to 4 controllers, booking sheet, first-booking sign-up, confirmation, my bookings, cancel | Price estimate line for customers (built, switched off) |
| Accounts | Google sign-in, profile with name and phone, ggLeap account created on first booking, forgot PC password | Facebook sign-in (built behind a switch, on when Meta approves); linking friends' ggLeap accounts |
| Coins and levels | Balance, coins, level and progress; level-up moves the ggLeap group; level gifts claimed at the counter | Apple Wallet and Google Wallet card; ggLeap challenges and leaderboards |
| Messages | WhatsApp confirmation and reminder in Arabic and English; web push for five events; install guidance on iPhone | A WhatsApp cancellation template |
| Admin | Today floor view, bookings, customers, top-ups, blocks, PS5 start and stop, prices, levels and rewards, booking rules, staff roles, audit log, system health | Reports and charts |
| Platform | PWA, Arabic and English | Native app |

**Targets the build is tested against**

- No double booking when 50 people try the same seat at once.
- During opening hours the map is never more than 60 seconds behind ggLeap, and says so when it is.
- First visit to the booking page is usable in 4 seconds on a 3G phone connection.
- Every acceptance item in `ACCESSIBILITY.md` passes in both languages.

**Monthly running cost**

| Item | Cost | Note |
|---|---|---|
| Vercel Pro | $20 | One seat. The free Hobby plan allows cron only once a day and is for non-commercial use. |
| Supabase Pro | $25 | One project in Frankfurt on the included Micro compute, with daily backups. |
| ggLeap API | $0 | Basic plan, included with ggLeap. Pro is $50 a month if ever needed. |
| WhatsApp | about $0.0077 per delivered message | Meta's "Other" market rate for +970 numbers; +972 numbers bill at Israel's row. At 1,000 bookings a month, two messages each, that is about $15. |
| Domain | yearly | glitch.ps through a .ps registrar. |

Fixed cost is $45 a month before messages. Staging runs on a free Supabase project.

## 2. Architecture

One Next.js app on Vercel and one Supabase project. There is no third server: the 30-second clock lives in Postgres and calls a route in the same Next.js app.

```mermaid
flowchart LR
  subgraph Browser["Customer and staff browsers (PWA)"]
    UI["Pages, floor map, service worker"]
  end
  subgraph Vercel["Vercel, region fra1"]
    APP["Server components and server actions"]
    TICK["POST /api/jobs/tick"]
    WAH["POST /api/whatsapp/webhook"]
    GG["ggLeap client: JWT, limiter, retries"]
  end
  subgraph Supabase["Supabase, Frankfurt"]
    AUTH["Auth: Google, Facebook"]
    DB[("Postgres with RLS")]
    RT["Realtime"]
    CRON["pg_cron + pg_net, every 30 s"]
  end
  GGL["ggLeap API"]
  WA["WhatsApp Cloud API"]
  PUSH["Browser push services"]

  UI -->|"pages, actions"| APP
  UI -->|"OAuth"| AUTH
  DB --> RT
  RT -->|"station_live, station_busy"| UI
  APP --> DB
  APP --> GG
  CRON -->|"POST with secret"| TICK
  TICK --> DB
  TICK --> GG
  GG -->|"max 20 requests a minute"| GGL
  TICK -->|"templates"| WA
  WA -->|"delivery status"| WAH
  WAH --> DB
  TICK -->|"VAPID"| PUSH
  PUSH --> UI
```

The browser talks only to Next.js and Supabase. Everything that touches ggLeap, WhatsApp or push goes through server code on Vercel.

### Components

| Component | Job | Notes |
|---|---|---|
| Next.js app (App Router, TypeScript) | Customer pages, admin pages, server actions, three route handlers | Functions pinned to `fra1`, next to the database |
| Supabase Auth | Google and Facebook sign-in, session cookies | `@supabase/ssr`, PKCE flow |
| Supabase Postgres | Our data, the ggLeap cache, the booking lock, the job queue | Row Level Security on every table |
| Supabase Realtime | Pushes map changes to open browsers | Two public tables with no personal data |
| pg_cron + pg_net | The clock: one job, every 30 seconds, posts to `/api/jobs/tick` | No Edge Functions |
| ggLeap client (`src/server/ggleap`) | The only code that calls ggLeap | Server-only module |
| WhatsApp Cloud API | Confirmation and reminder templates | Webhook records delivery |
| Web push (`web-push`, VAPID) | The other notifications | Service worker shows them |

### How data moves

1. **Reading the map.** The page is server-rendered with the current station states from `station_live` and `station_busy`. The browser then subscribes to both tables through Realtime. If the socket drops, it falls back to `GET /api/map/state` every 30 seconds.
2. **Booking.** A server action checks the rules, takes the lock in Postgres (one transaction, section 5.3), then calls ggLeap `/bookings/create`. On success the booking is confirmed and the WhatsApp message is queued. On a ggLeap timeout the booking waits as `pending_sync` and the tick finishes it.
3. **The tick.** Every 30 seconds Postgres posts to `/api/jobs/tick` with a shared secret. The route takes an advisory lock, then runs whatever is due: live sync, booking sync, outbox, notifications, no-show sweep, coins, levels.
4. **Staff actions.** Top-ups, PS5 start and stop, blocks and cancellations are server actions that call ggLeap first, then write our tables and the audit log.
5. **Messages.** The tick sends due WhatsApp templates and pushes. Meta's webhook updates delivery status.

### Why this clock

| Option | Result | Verdict |
|---|---|---|
| Vercel Cron | Once a minute at best on Pro, and Vercel now labels cron jobs a legacy feature | Too slow for 30 s |
| pg_cron calling a Supabase Edge Function | 30 s works, but Edge Functions run on Deno: a second runtime and a second copy of the ggLeap client | More to maintain |
| **pg_cron + pg_net calling a Next.js route** | 30 s works (`'30 seconds'` schedule). One codebase, one ggLeap client, one place to read logs | **Chosen** |
| A small always-on worker | Exact timing, but a third host to pay for and watch | Not needed |

The cost of the choice: if the Vercel deployment is down, polling stops. The map then shows "آخر تحديث قبل 3 دقايق" / "Last updated 3 minutes ago" once `station_live.updated_at` is older than 2 minutes, and the admin health screen turns red.

## 3. Data model

Postgres holds three kinds of table: data we own, a cache of ggLeap, and two public projections the map reads. ggLeap stays the source of truth for devices, sessions, balance, bookings, groups and coins; a cache row is never edited by hand.

**Conventions:** schema `public` for everything under Row Level Security; schema `private` (not exposed through the Supabase API) for the ggLeap JWT, rate-limit counters and job locks. Keys are `uuid` unless the id is a readable code. Times are `timestamptz` in UTC. Money is `numeric(8,2)` in ILS. Every table has `created_at` and `updated_at`.

### Tables we own

| Table | Key fields | Purpose |
|---|---|---|
| `profiles` | `id` (= `auth.users.id`), `full_name`, `phone_e164` unique, `whatsapp_e164`, `whatsapp_opt_in`, `whatsapp_opt_in_at`, `locale`, `role` (customer, staff, owner), `ggleap_user_uuid` unique, `ggleap_username`, `ggleap_employee_uuid` (staff only), `level_id`, `lifetime_coins`, `booking_paused_until`, phone_verified_at, `deleted_at` | One row per signed-in person; the link to the ggLeap account |
| `zones` | `id` (`pc-regular`, `pc-vip-1`, `pc-vip-2`, `ps5-regular`, `ps5-vip-1`, `ps5-vip-2`), `device` (pc, ps5), `tier` (regular, vip), `floor` (0, 1), `name_ar`, `name_en`, `whole_room` | The six bookable zones |
| `stations` | `id` (`pc-01` to `pc-34`, `ps-1` to `ps-7`), `label` (`01` to `34`, `P1` to `P7`), `zone_id`, `device`, `ggleap_device_uuid` unique, `active` | 41 stations. `label` is what the sign says and can be edited; `id` never changes. |
| `settings` | One row, one typed column per rule (list in section 5.1) | Booking rules and switches |
| `opening_hours`, `closures` | `weekday`, `opens`, `closes` (may pass midnight), `closed`; `closures.date`, `reason` | When booking is possible |
| `prices` | `zone_id`, `kind` (hourly, controller_hourly, whole_room_hourly, package), `controllers`, `minutes`, `name_ar`, `name_en`, `amount_ils`, `ggleap_ref_type`, `ggleap_ref_uuid`, `active` | Prices shown and estimated by our app |
| `levels` | `id` 1 to 5, `key`, `name_en`, `name_ar`, `threshold_coins`, `ggleap_group_uuid`, `play_discount_pct`, `product_discount_pct`, `free_minutes_monthly` | The five levels |
| `rewards`, `reward_claims` | `rewards.level_id`, `title_ar`, `title_en`, `kind` (gift, perk); `reward_claims.profile_id`, `reward_id`, `unlocked_at`, `claimed_at`, `claimed_by` | Level gifts and who collected them |
| `bookings` | `id`, `code` (six characters), `profile_id`, `device`, `status`, `starts_at`, `ends_at`, `controllers`, `whole_room_zone_id`, `source` (web, admin, ggleap), `ggleap_booking_uuid` unique, `idempotency_key` unique, `estimated_total_ils`, `checked_in_at`, `cancelled_at`, `cancelled_by`, `cancel_reason`, `guest_name`, `guest_phone` | One booking, one or more stations |
| `station_occupancy` | `station_id`, `during` (`tstzrange`), `kind` (booking, hold, block), `booking_id`, `hold_key`, `expires_at`, `created_by` | **The lock.** One row per station per time range. Bookings, short holds and walk-in blocks share it. |
| `console_sessions` | `station_id`, `booking_id`, `ggleap_user_uuid`, `controllers`, `started_at`, `expected_end`, `ended_at`, `started_by`, `ended_by` | PS5 sessions started from our admin |
| `coin_ledger` | `profile_id`, `observed_at`, `balance_before`, `balance_after`, `delta`, `kind` (baseline, earn, spend, adjust), `note` | How lifetime coins are counted (section 7) |
| `notifications` | `profile_id`, `booking_id`, `channel` (whatsapp, push), `type`, `payload`, `status`, `scheduled_for`, `sent_at`, `provider_message_id`, `error`; unique (`booking_id`, `type`, `channel`) | Queue and history of every message |
| `push_subscriptions`, `notification_prefs` | `endpoint` unique, `p256dh`, `auth`, `platform`, `failed_count`; one boolean per event type | Web push |
| `announcements` | `title_ar`, `title_en`, `body_ar`, `body_en`, `publish_at`, `sent_at`, `created_by` | Tournament announcements |
| `ggleap_outbox` | `op`, `payload`, `idempotency_key`, `status` (queued, sending, done, failed, dead), `attempts`, `next_attempt_at`, `last_error`, `booking_id`, `profile_id` | Writes to ggLeap that must be retried |
| `sync_conflicts` | `kind`, `station_id`, `booking_id`, `gg_booking_uuid`, `detail`, `resolved_at`, `resolved_by` | Where ggLeap and our data disagree and a person must decide |
| `audit_log` | `actor_id`, `actor_role`, `action`, `entity`, `entity_id`, `before`, `after`, `amount_ils`, `ip`, `user_agent`, `created_at` | Append-only record of staff actions |

### Cache of ggLeap

| Table | Filled from | Refreshed |
|---|---|---|
| `gg_machines` (`uuid`, `name`, `station_id`, `state`, `user_uuid`, `raw`, `synced_at`) | `GET /machines/get-all` | Every 30 s when open |
| `gg_consoles` (`uuid`, `name`, `station_id`, `in_use`, `users`, `guests`, `raw`, `synced_at`) | `GET /consoles/get-all` | Every 30 s when open |
| `gg_bookings` (`uuid`, `starts_at`, `ends_at`, `device_uuids`, `user_uuid`, `metadata`, `raw`, `booking_id`, `synced_at`) | `GET /bookings/get-bookings` | Every 60 s when open |
| `gg_users` (`ggleap_user_uuid`, `balance_ils`, `coins`, `group_uuid`, `synced_at`) | `GET /coins/all-balances`, `GET /users/summaries`, `GET /users/user-details` | Coins every 5 min; one user on demand, at most once a minute |
| `gg_transactions` (`user_uuid`, `occurred_at`, `type`, `amount`, `description`, `raw`) | `GET /transactions/history` | On demand when the customer opens History, cached 5 min |
| `gg_sync_state` (`job`, `last_run_at`, `last_ok_at`, `last_error`, `calls_today`) | The tick | Every run |

### Public projections for the map

| Table | Fields | Written by |
|---|---|---|
| `station_live` | `station_id`, `state` (free, playing, offline), `busy_until`, `updated_at` | Live sync |
| `station_busy` | `station_id`, `during`, `kind` (booked, held, blocked) | A trigger on `station_occupancy` |

These two hold no names, phones or booking ids. They are the only tables an anonymous visitor can read, and the only ones on Realtime.

### The lock

```sql
create extension if not exists btree_gist;

create table station_occupancy (
  id          uuid primary key default gen_random_uuid(),
  station_id  text not null references stations(id),
  during      tstzrange not null,
  kind        occupancy_kind not null,   -- booking | hold | block
  booking_id  uuid references bookings(id) on delete cascade,
  hold_key    uuid,
  expires_at  timestamptz,               -- holds only
  created_by  uuid,
  constraint station_no_overlap
    exclude using gist (station_id with =, during with &&)
);
```

Postgres itself refuses a second row for the same station and an overlapping time. No application code can get around it.

### Relations

- `profiles` 1 to many `bookings`, `coin_ledger`, `notifications`, `push_subscriptions`, `reward_claims`.
- `bookings` 1 to many `station_occupancy` (one per station). Cancelling deletes those rows, which frees the seats.
- `zones` 1 to many `stations` and `prices`. `levels` 1 to many `rewards`.
- `gg_machines` and `gg_consoles` point to `stations` through `ggleap_device_uuid`.

### Row Level Security

Every table has RLS on and no policy by default. Writes that matter (bookings, occupancy, balances, roles) happen only in server code with the service key, or in `security definer` functions. Role checks use `private.is_staff()` and `private.is_owner()`, which read `profiles.role`.

| Table | Anonymous | Customer | Staff | Owner |
|---|---|---|---|---|
| `station_live`, `station_busy`, `zones`, `stations`, `opening_hours`, `closures`, `levels`, `rewards` | Read | Read | Read | Read, write |
| `settings`, `prices` | Read through a view with the public columns | Same | Read | Read, write |
| `profiles` | None | Read own row; update own `full_name`, `locale`, WhatsApp consent | Read all | Read all, change roles |
| `bookings`, `console_sessions` | None | Read own | Read all | Read all |
| `station_occupancy` | None | None | Read | Read |
| `coin_ledger`, `reward_claims`, `notifications`, `notification_prefs`, `push_subscriptions` | None | Read own; write own prefs and subscriptions | Read | Read |
| `gg_users`, `gg_transactions` | None | Read own rows (matched on `ggleap_user_uuid`) | Read | Read |
| `gg_machines`, `gg_consoles`, `gg_bookings`, `gg_sync_state`, `sync_conflicts`, `ggleap_outbox` | None | None | Read | Read |
| `announcements` | Read published | Read published | Read | Read, write |
| `audit_log` | None | None | None | Read. No one can update or delete; a trigger rejects it. |

## 4. ggLeap integration

One server-only module, `src/server/ggleap`, makes every ggLeap call. It shares one JWT, counts every request against the plan's limits, and never retries a write blindly.

### 4.1 Token handling

- The center's AuthToken lives in the Vercel environment variable `GGLEAP_AUTH_TOKEN` (Production only). ggLeap shows it once when it is generated, so the owner also keeps it in a password manager.
- `POST /authorization/public-api/auth` returns a JWT valid for 10 minutes. The JWT and its fetch time are stored in `private.gg_auth` (one row), so every serverless instance uses the same one.
- Any caller that finds the JWT older than 5 minutes renews it under `pg_advisory_xact_lock`, so only one instance renews. A 401 triggers one renewal and one retry.
- The logger redacts `Authorization`, the AuthToken and any `Password` field. PC passwords are never written to our database, the outbox or logs.

### 4.2 The client

`ggleap.call(endpoint, body, { priority, kind })` where `priority` is `interactive` (a person is waiting) or `background` (the tick), and `kind` is `read` or `write`.

- **Schemas.** Each endpoint has a Zod request and response schema in `schemas.ts`, written from the spike fixtures. A response that fails its schema is logged with the raw body and treated as a server error.
- **Limiter.** `private.gg_take_token(priority)` keeps a per-minute and a per-day counter in Postgres. Per minute: 20 in total, of which background may use at most 10. Per day (the quota resets at midnight UTC): at 8,500 calls live polling slows to 60 s and coins to 30 min; at 9,500 background work stops except bookings every 5 min; interactive calls continue to 10,000.
- **Timeouts.** 8 s for interactive calls, 15 s for background.
- **Retries.** Reads: up to 3 tries at 0.5 s, 1.5 s and 4 s with jitter, on network errors and 5xx. Writes: never repeated without first checking whether the first try landed (section 4.5).

### 4.3 Sync jobs and the request budget

The included Basic plan allows 20 requests a minute and 10,000 a day. "Open" below means opening hours plus 30 minutes on each side: 15 hours a day with the default hours.

| Job | ggLeap calls per run | When open | When closed | Calls a day |
|---|---|---|---|---|
| JWT renewal | 1 | 5 min | 5 min | 288 |
| Live: `/machines/get-all` + `/consoles/get-all` | 2 | 30 s | 5 min | 3,816 |
| Bookings: `/bookings/get-bookings` for now minus 1 h to the booking horizon | 1 | 60 s | 10 min | 954 |
| Coins: `/coins/all-balances` | 1 | 5 min | 60 min | 189 |
| Balances: `/users/summaries` | 1 | 15 min | Off | 60 |
| Reference: `/user-groups/list`, `/pos/gamepasses/*`, `/pos/products/*` | 3 to 4 | Nightly at 04:00 |  | 4 |
| **Background total** |  |  |  | **about 5,****3****00** |

That leaves about 4,700 calls a day and 14 a minute for people: a booking costs 1 to 3 calls, opening the account 1 to 2 (cached for a minute), a staff action 1.

What each job does besides fetching:

- **Live:** upserts `gg_machines` and `gg_consoles`, recomputes `station_live`, marks bookings as checked in (section 5.4), and lists any ggLeap device that is not mapped to a station on the admin health screen.
- **Bookings:** reconciles ggLeap with our bookings (section 5.7).
- **Coins:** writes the coin ledger and triggers level-ups (section 7).
- **Outbox, notifications, no-show sweep, hold cleanup:** run on every tick and call ggLeap only when there is work.

### 4.4 Booking create, update and cancel

**Create**

1. `book_stations()` in Postgres writes the booking as `pending_sync` and its occupancy rows in one transaction. A clash stops here.
2. First booking only: `POST /users/create` with the chosen username and PC password, name, phone and email. The returned user id is saved on the profile. The password is passed through and dropped.
3. `POST /bookings/create` with `Machines` or `ConsoleUuids`, `UserUuid`, `Start`, `Duration`, `BookerPhone`, `BookerEmail`, `ShouldLockPc: true` and `Metadata: { glitch_id, controllers, whole_room }`.
4. Success: status `confirmed`, `ggleap_booking_uuid` saved, WhatsApp confirmation queued.
5. ggLeap says the device is taken or the request is invalid: occupancy rows deleted, status `failed`, the customer is told which station to change.
6. Timeout, 5xx or rate limit: the booking stays `pending_sync` and an outbox row is queued. The customer sees "عم نأكّد حجزك…" / "Confirming your booking…" and the page updates when the status changes.

The outbox retries at 5 s, 15 s, 45 s, 2 min and 5 min. Before each retry it reads `/bookings/get-bookings` for that time window and looks for `Metadata.glitch_id` (or the same user, start and devices). If the booking is already there, it adopts it. After the last retry the booking becomes `failed`, the seats are released, the customer gets a push and the admin health screen shows it.

**Update** (staff only; customers cancel and rebook)

1. New occupancy rows are inserted as a 2-minute hold tied to the booking. A clash stops here.
2. `POST /bookings/reassign-booked-machine` for a seat move, or `POST /bookings/update` for a time change.
3. Success: the old rows are deleted and the hold becomes the booking. Failure: the hold is deleted and nothing changed.

**Cancel**

1. One transaction sets `cancelled` and deletes the occupancy rows, so the seats are free at once.
2. The outbox calls `POST /bookings/delete` until it succeeds. "Not found" counts as success.
3. A booking that already started is ended by staff with `POST /bookings/finish`.

### 4.5 Idempotency

- The browser creates an `idempotency_key` when the sheet opens. `bookings.idempotency_key` is unique, so a double tap or a retry returns the same booking.
- Outbox rows are unique on (`op`, `idempotency_key`).
- **Money is never retried automatically.** If `/users/add-balance` times out, the top-up is recorded as `unknown`. Staff see "تأكّد من ggLeap قبل ما تعيد" / "Check ggLeap before you try again" and a Check button that reads `/transactions/history` for that customer's last 5 minutes and matches the amount.

### 4.6 Errors

| Kind | Cause | When a person is waiting | In the tick |
|---|---|---|---|
| `auth` | 401 after one renewal | "Booking is paused for a moment"; alert on admin health | Stop the tick; alert |
| `rate_limited` | Over 20 a minute | Fail fast; bookings fall to the outbox | Skip this run |
| `quota_exhausted` | Over the daily quota | Same; the admin banner offers the Pro plan | Background stops until midnight UTC |
| `conflict` | Device already booked | "المحطة 07 انحجزت هلّأ. اختار محطة ثانية." / "Station 07 was just booked. Pick another one." | Write a `sync_conflicts` row |
| `validation` | Bad field | Generic error; full body logged | Outbox row goes to `dead` |
| `not_found` | Unknown id | Treated as done for deletes | Same |
| `server`, `timeout`, `network` | 5xx or no answer | Reads retry; writes go to the outbox | Retry next run |

### 4.7 Endpoints used

| Area | Endpoints |
|---|---|
| Auth | `POST /authorization/public-api/auth` |
| Devices | `GET /machines/get-all`, `GET /consoles/get-all`, `POST /consoles/user-action` |
| Bookings | `GET /bookings/get-bookings`, `POST /bookings/create`, `update`, `delete`, `finish`, `reassign-booked-machine`; `POST /bookings/get-available-machines` (audit only) |
| Customers | `GET /users/check-username`, `POST /users/create`, `POST /users/reset-password`, `GET /users/user-details`, `GET /users/summaries` |
| Money and history | `POST /users/add-balance`, `GET /transactions/history`, `GET /sessions/get-user-sessions` |
| Coins and levels | `GET /coins/all-balances`, `GET /coins/balance`, `GET /user-groups/list`, `POST /user-groups/apply-free-group` |
| Prices | `/pos/gamepasses/*`, `/pos/products/*` (read) |

### 4.8 The fake ggLeap

- `tools/fake-ggleap` is a small Node server with the same paths as the endpoints above and in-memory state: 34 machines, 7 consoles, 5 groups, 6 customers.
- It enforces the same 20-a-minute limit and 10-minute JWT, so the limiter and the renewal are tested for real.
- Control routes under `/__control` set the clock, add latency, fail the next N calls with a chosen status, drop a response after the write landed (to test timeouts), change a machine's state, add coins, and create a booking "made in the ggLeap admin".
- `GGLEAP_BASE_URL` selects it. Local development, integration tests and end-to-end tests all use it. On Preview deployments the same handlers are mounted at `/api/fake-ggleap/*` when `FAKE_GGLEAP=1`.
- It is kept honest by the spike fixtures: both the fake's responses and the recorded real ones must pass the same Zod schemas. `pnpm gg:contract` runs the read-only calls against the live API and reports any drift; run it before each release.

### 4.9 Spikes against the live account (Phase 0)

Run with the owner present, outside opening hours, using a test customer `glitch_test`, PC 34 and console P5. Every created record is deleted afterwards. Results go to `docs/ggleap/SPIKE-REPORT.md` with the raw responses saved as fixtures.

| # | Question | How | Fallback if the answer is bad |
|---|---|---|---|
| S1 | Formats of `Machines`, `Duration`, `Start` or `StartLocal`; is `Metadata` returned by `get-bookings`? | Create, read back and delete a booking with each variant | The client adapts to whatever works. Without `Metadata`, bookings are matched on user, start and devices. |
| S2 | Real limits on GLITCH's plan and what a rejected call looks like | Read Settings, API, API rate limits; send 25 reads in a minute | Under 20 a minute: live polling at 60 s. Daily quota too tight: Pro plan at $50 a month. |
| S3 | Is "total coins ever earned" available? | Inspect `/coins/all-balances`, `/leaderboards/coins`, `/transactions/search`, `/activity-logs` for coin earnings | The polling ledger in section 7 |
| S4 | Console state and console bookings | Read `/consoles/get-all` idle and in use; create two overlapping console bookings | Our occupancy and `console_sessions` are the truth for consoles; the ggLeap booking is written for staff to see |
| S5 | Can ggLeap bill per controller, and can prices be read? | Try an offer or game pass per controller count; read `/pos/gamepasses/*` | ggLeap bills the console's base rate; staff add an "Extra controller" product at the POS; our admin shows the amount |
| S6 | Does the 30 s tick hold? | Measure both `get-all` calls and the pg_net round trip over an hour | Live polling at 60 s |
| S7 | Is `apply-free-group` the right call for levels? | Apply a group to `glitch_test`; check `user-details` and a session's price | `POST /users/update` with the group; failing that, an admin to-do list "Move in ggLeap" |
| S8 | Does ggLeap reject overlapping bookings? | Two API bookings on one PC; then one made in the ggLeap admin over an API booking | Our lock is the first line; reconciliation flags the rest |
| S9 | `/users/create` rules and what `/users/reset-password` sends | Create and reset `glitch_test` | Reset by staff at the counter |
| S10 | `add-balance`: `PaymentMethod` values, is `EmployeeUuid` required, does it show in `/transactions/history`? | Add 1 ILS, read history, refund | One shared "GLITCH Web" employee; top-ups checked by hand on timeout |
| S11 | What a booking does on the PC (`ShouldLockPc`, `Otp`) and ggLeap's own auto-release | Book PC 34 ten minutes ahead and watch | Switch ggLeap's own no-show release off so only our job cancels |

## 5. Booking logic

A station is free for a time window when nothing in `station_occupancy` overlaps it and nobody is on it right now for a window that starts soon. The same rule serves PCs and PS5s; only the source of "right now" differs.

### 5.1 Rules and defaults

All live in `settings` and are editable in the admin under Booking rules. Server code reads them on every booking; nothing is hard-coded.

| Setting | Default | Meaning |
|---|---|---|
| `min_booking_minutes` | 60 | Shortest booking |
| `max_booking_minutes` | 360 | Longest booking (the sheet's stepper stops at 6 hours) |
| `slot_step_minutes` | 60 | Start times offered (the canvas shows whole hours) |
| `booking_horizon_days` | 4 | Today plus three days (the four day chips) |
| `lead_time_minutes` | 10 | The earliest start is the next slot at least this far away |
| `free_cancel_minutes` | 60 | Cancelling later than this before the start counts as a late cancel |
| `no_show_minutes` | 15 | An unclaimed booking is released this long after its start |
| `reminder_minutes_before` | 60 | WhatsApp reminder |
| `push_starting_minutes_before` | 10 | "About to start" push |
| `hold_minutes` | 10 | How long seats are held during first-booking sign-up |
| `max_stations_per_booking` | 10 | A whole VIP room |
| `max_active_bookings` | 2 | Upcoming bookings one customer may hold |
| `walkin_buffer_minutes` | 60 | A station in use now is unavailable for windows that start within this time |
| `strikes_enabled`, `strike_limit`, `strike_window_days`, `strike_pause_days` | off, 3, 30, 7 | Optional pause of online booking after repeated no-shows |
| `low_balance_threshold_ils` | 10 | Low-balance push |
| `show_price_estimate` | off | Shows the estimate line in the sheet |
| `booking_enabled`, `whatsapp_enabled`, `push_enabled`, `sync_enabled`, `facebook_login_enabled` | on, on, on, on, off | Switches |
| `utc_offset_override_minutes` | empty | Forces the local offset if the time zone data is wrong (section 5.9) |

Opening hours are per weekday in `opening_hours` (seeded 12:00 to 02:00 every day), with one-off closed dates in `closures`.

### 5.2 What the map shows: the reference window

The map always answers "is this station free for this window?". The window starts as the next slot plus the minimum length, which is the canvas's "live" view. It follows the day, start and length chosen in the sheet, and stays when the customer taps "غيّر المحطات" / "Change stations".

| State on the map | Rule for window W | Tappable |
|---|---|---|
| Yours (amber) | In the customer's selection | Yes, to remove |
| Booked (hatch) | A `station_busy` row of kind booked, held or blocked overlaps W; or the station is inactive or offline in ggLeap | No |
| Playing (grey, screen on) | W starts within `walkin_buffer_minutes` of now, `station_live.state` is playing, and `busy_until` is empty or after W's start | No |
| Free (outline) | None of the above | Yes |

- **Showing the window.** When W is not the default, the bottom bar's second line leads with it: "بكرا 20:00–22:00 · دوس على محطة فاضية" / "Tomorrow 20:00–22:00 · tap a free station".
- **Nothing free.** If the lit zone has no free station in W, that line becomes a text button: "ولا محطة فاضية بهالوقت. جرّب وقت ثاني" / "Nothing free at this time. Try another time". It opens the sheet with no stations so the customer can pick a day and time, then return to the map. The Book button stays disabled until a station is picked.
- **Time chips.** A start time is struck through and disabled when any picked station is busy in [start, start + length), when it is outside opening hours, or when it is in the past. Its label reads "18:00، محجوز" / "18:00, taken".
- **Length.** The + button is disabled when one more step would run into a busy range or past closing.
- **VIP PS5 room labels.** "عم يلعب حدا · بتفضى 21:00" uses `busy_until`; without a known end it reads "عم يلعب حدا" only. "محجوزة 20:00–22:00" shows the booked range that overlaps W.
- **One device type per booking.** Once a PC is picked, PS5 stations cannot be added, and the reverse. The controllers row appears when the selection is PS5, whatever the filter says.

### 5.3 The lock, holds and double bookings

`book_stations(profile, stations[], start, end, controllers, whole_room, idempotency_key, hold_key)` is one Postgres function and one transaction:

1. If a booking with this `idempotency_key` exists, return it.
2. Delete expired holds on these stations, and this caller's own hold.
3. Re-check every rule from 5.1 on the server: opening hours, lengths, horizon, active-booking cap, one device type, stations active, customer not paused.
4. Insert the booking and one `station_occupancy` row per station. If the exclusion constraint fires (SQLSTATE `23P01`), roll back and return the stations that clashed.

- **Two people, one seat.** Both may turn it amber; selection is local. The first to press Book wins. The second gets "المحطة 07 انحجزت هلّأ. اختار محطة ثانية.", the seat turns hatched through Realtime, and their other seats stay selected.
- **Holds.** Only first-time customers get one. `hold_stations(hold_key, stations, window)` runs when they leave the sheet for sign-up, lasts `hold_minutes`, and shows to others as booked. One hold per browser; five holds per IP per 10 minutes.
- **Returning customers** need no hold: Book is one atomic call.

### 5.4 Availability for PCs and PS5s

|  | PCs | PS5s |
|---|---|---|
| Booked ranges | `station_occupancy` | `station_occupancy` |
| "Playing now" | `gg_machines.state` shows a session | `gg_consoles` has `Users` or `Guests`, or an open `console_sessions` row |
| `busy_until` | The booking's end when the session belongs to a booking; otherwise empty | The booking's end, or `console_sessions.expected_end` entered by staff; otherwise empty |
| ggLeap's own check | `/bookings/get-available-machines`, used only in the nightly audit | None exists; ours is the only one |
| Extra choice | None | Controllers 1 to 4, the same for every console in the booking; saved in `bookings.controllers` and in ggLeap `Metadata` |

**Check-in.** A PC booking is checked in when any of its machines starts a session between 10 minutes before the start and the no-show deadline, or when staff tap "وصل" / "Arrived". A PS5 booking is checked in when staff start its session.

### 5.5 Whole-room VIP bookings

- Applies to `pc-vip-1` and `pc-vip-2`, ten seats each. A VIP PS5 room has one console, so booking the console is booking the room.
- In the sheet, when every picked station is in one VIP PC room and the room's other seats are free for the window, a text button appears under the station chips: "احجز الغرفة كلها" / "Book the whole room". It selects all ten. "رجّع محطاتي" / "Back to my seats" undoes it.
- Picking all ten by hand is treated the same way.
- The booking stores `whole_room_zone_id`, is priced with the `whole_room_hourly` row, and is written to ggLeap with all ten machines.

### 5.6 Cancellation, no-shows and strikes

```mermaid
stateDiagram-v2
  [*] --> pending_sync: Book
  pending_sync --> confirmed: ggLeap accepted
  pending_sync --> failed: ggLeap refused or retries ran out
  confirmed --> checked_in: session started or staff tapped Arrived
  confirmed --> cancelled: customer or staff cancelled
  confirmed --> no_show: start + no_show_minutes passed
  checked_in --> completed: end time passed
```

- **Customer cancel.** Possible until the start time, from My bookings. Earlier than `free_cancel_minutes` before the start it is a clean cancel. Later, it is still allowed, because an early warning frees the seat, and is recorded as a late cancel.
- **No-show sweep** (every tick). `confirmed` bookings past start + `no_show_minutes` with no check-in become `no_show`; the seats are freed; the outbox deletes the ggLeap booking; the customer gets a push.
- **Completion.** `checked_in` bookings become `completed` at their end time.
- **Strikes.** Late cancels and no-shows in the last 30 days are counted on the customer's admin page. Pausing online booking after three is built and switched off.
- **Hold cleanup** (every tick). Expired holds are deleted.

### 5.7 When ggLeap and our data disagree

The bookings job runs these rules every 60 seconds.

1. **Known booking changed in ggLeap** (staff moved it there): ggLeap wins; our occupancy moves. If the move clashes with another of our bookings, a `sync_conflicts` row is written and staff get a push. Nothing is cancelled automatically.
2. **Unknown booking carrying our ****`glitch_id`****:** adopt it; this completes a `pending_sync`.
3. **Unknown booking without it** (made in the ggLeap admin): insert it as a booking with `source = ggleap` and occupancy rows. A clash becomes a `sync_conflicts` row.
4. **Our confirmed booking missing from ggLeap twice in a row:** mark it cancelled by ggLeap, free the seats, push the customer.
5. **Someone else is playing on a station 15 minutes before its booking:** a heads-up item on the admin Today screen.
6. **Nightly audit:** compare `/bookings/get-available-machines` for three sample windows with our own PC availability. A mismatch is a warning on the health screen.

### 5.8 Walk-in blocks

- On the admin Today screen, staff tap a station and choose Block for 1 hour, 2 hours, or until unblocked. This writes a `block` row in `station_occupancy`; the map shows the station as booked within seconds.
- If a booking already sits inside the block's time, the block is refused and the bookings are listed; staff move or cancel them first.
- A block is ours only and is not sent to ggLeap. The walk-in's session shows up as "playing" through the live sync.

### 5.9 Time zone

- Times are stored in UTC and computed in `Asia/Hebron` in one module, `src/lib/time.ts`. No other file does date maths.
- **Business day.** A day chip covers one opening period. With hours 12:00 to 02:00, the 00:00 and 01:00 starts belong to the previous day's chip, after 23:00. A booking may cross midnight.
- **Daylight saving.** Palestine's change dates are set by government decision, sometimes at short notice, and server time zone data can lag. `utc_offset_override_minutes` forces the offset. The admin health screen compares server Hebron time with the staff device's clock and warns at a 30-minute difference.
- Digits are Western and the clock is 24-hour in both languages.

## 6. Screens

The booking flow (C1 to C4) is built from the canvas page "Version 2 (19 Nov)" pixel for pixel. Every other screen below is new and uses the same tokens, the same 45° cut and the same voice.

### 6.1 Rules shared by every screen

| Topic | Rule |
|---|---|
| Tokens | Only the design system's tokens: `bg` #0E1416, `surface` #1E282C, `surface-raised` #26343A, `line` #6E7E85, `line-quiet` #2E3B40, `ink` #FFFFFF, `ink-muted` #A7B2B7, `danger` #F05A4A, `amber` #FDAD07. No raw hex in components. |
| Shape | Square corners. One 45° cut on the bottom-left: 6 px on filters, 10 px on buttons and inputs, 16 px on cards, sheets and the map plate. Chips and station squares are not cut. |
| Amber | Picked stations, the lit zone's glow, and one main action per screen. Nothing else: progress bars, links, icons and "today" markers are white. |
| Type | Arabic headlines in Noto Kufi Arabic Bold; Arabic text in IBM Plex Sans Arabic; English headlines in Chakra Petch Bold Italic; every number in Chakra Petch. No all-caps labels, no small label above a heading. |
| Icons | None from a library. The few needed (back, account, share) are 2 px square-cut lines on a 24 px grid, as on the canvas. No emoji. |
| Loading | Blocks in `surface-raised` in the shape of the final layout. No spinners. The map plate draws at once from bundled geometry, with stations at 35% until states arrive. |
| Empty | One plain sentence and, where it helps, the next action as the screen's amber button. |
| Error | Inline, in `danger`, saying what happened and what to do, with a retry. Never a toast alone. |
| Offline | A bar under the header: "ما في إنترنت. اللي شايفه ممكن يكون قديم." / "You're offline. What you see may be out of date." Buttons that write are disabled and say why. |
| No permission | Customer pages open the sign-in sheet and return. Admin pages show "هاي الصفحة للموظفين بس." / "This page is for staff only." with a link home. |

### 6.2 The floor map component

Port `MapV2` as it is. Geometry is data in `src/features/map/geometry.ts`; these are the canvas's numbers.

| Item | Value |
|---|---|
| World | 756 × 628. Ground plate 358 × 600 at (0, 28); upper plate 358 × 600 at (398, 28); a floor label above each |
| Zones on the ground plate (x, y, w, h) | PS5 (186, 8, 164, 172); VIP 1 (8, 262, 108, 330); PC (124, 262, 110, 330); VIP 2 (242, 262, 108, 330) |
| Zones on the upper plate | VIP PS5 1 (96, 8, 254, 288); VIP PS5 2 (96, 304, 254, 288) |
| Corridor PCs | 01 to 07 at x 126, y 278 + 44 × i, screen on the left; 08 to 14 at x 188, screen on the right |
| VIP PCs | 15 to 19 at x 10 and 20 to 24 at x 70 (VIP 1); 25 to 29 at x 244 and 30 to 34 at x 304 (VIP 2); y 286 + 60 × j |
| PS5s | P1 (192, 44), P2 (192, 112), P3 (297, 24), P4 (297, 76), P5 (297, 128); P6 (163, 22) and P7 (163, 318) on the upper plate |
| Glyph sizes | PC 44 × 40; PS5 sofa 48 × 50; VIP PS5 room 120 × 196 |
| Camera | Overview fits the world. Floor fits one plate and leaves 56 px for the floor buttons. Focus fits the lit zones plus 10 px, at most 1.7×. Move: 560 ms, `cubic-bezier(.32,.72,0,1)` |
| Dimming | Unlit zones 35%; 18% under the VIP filter, with the room furniture at 45% |
| VIP effect | Screens power on 55 ms apart with a 760 ms flicker; amber corner brackets with the cut on the bottom-left |
| Tapping | Stations are tappable only in a lit zone, and on a phone only once the camera has focused. In the overview, zones are the tap targets. |
| Structure | Each station is a real `button` holding a small SVG, inside one transformed layer. The map root is always left-to-right; only its labels follow the language. |

### 6.3 Customer screens

**C1. Book** · `/[locale]/book`, also the home page · canvas `MainV2`, `DesktopV2`

- **Purpose:** see the whole center, light a zone, pick stations.
- **States:** loading; live; stale (a line above the key, "آخر تحديث قبل 3 دقايق", once data is 2 minutes old); offline; nothing free in the zone (section 5.2); booking switched off (the map stays, the button's place reads "الحجز أونلاين واقف هلّأ. احكي معنا على الكاونتر."); error with retry.
- **Reads:** `zones`, `stations`, `station_live`, `station_busy` (Realtime), public settings, `opening_hours`.
- **Writes:** nothing. Filter, selection, day, start and length live in the URL (`?d=pc&t=vip&s=20,21,22&day=2026-11-20&at=20:00&len=120`), so refresh, back, sharing and the return from Google all keep them.
- **Small phones:** at 320 px the filters wrap to two rows, the map shrinks, and the button moves under the summary.

**C2. Booking details** · bottom sheet on phones, the "Your booking" panel on desktop · canvas

- **Purpose:** day, start, length, controllers for PS5, then Book.
- **Additions to the canvas:** the whole-room text button (5.5); the estimate line, off at launch.
- **States:** loading times; no free time that day ("ولا وقت فاضي للمحطات اللي اخترتها بهاليوم. جرّب يوم ثاني أو غيّر المحطات."); submitting ("عم نحجز…"); seat just taken (message above the button; that chip turns hatched and can be removed); confirming (`pending_sync`); rule refused, for example "عندك حجزين جايين. الغي واحد أو استنى يخلص."; offline.
- **Reads:** `station_busy` for the picked stations over the booking horizon; settings; `prices` when the estimate is on.
- **Writes:** `createBooking` for a signed-in customer with a complete profile; otherwise `holdStations`, then C3.
- **Keyboard:** focus is trapped in the sheet; Escape closes; focus returns to Continue.

**C3. First booking: sign-up** · `/[locale]/book/signup` · canvas

- **Purpose:** sign in once, give name and phone, choose the ggLeap username and PC password.
- **Behaviour:** signed out, the screen is as drawn. After Google returns, the two buttons become one row, "rami.k@gmail.com · مش إنت؟", the name is prefilled, and the divider reads "كمّل معلوماتك" / "Now your details". Pressing Confirm while signed out keeps the fields, moves focus to the Google button and says "سجّل دخول بـ Google عشان نحفظ حجزك" / "Sign in with Google so we can save your booking". The Facebook button is hidden until its switch is on.
- **Fields:** full name; mobile (accepts 05XXXXXXXX, +970 and +972 forms); WhatsApp consent, ticked by default as drawn; username (3 to 20 English letters, digits, dot, underscore; checked against `/users/check-username` half a second after typing stops); PC password (6 or more).
- **States:** signed out; signed in; checking username; username taken ("الاسم مأخوذ. جرّب اسم ثاني. إذا هذا حسابك من الكاونتر، خبّر الموظف يربطه."); submitting; account creation failed (retry; all fields kept except the password); hold expired and seats gone (back to the map with the conflict message); offline.
- **Reads:** session, `profiles`, the hold. **Writes:** `completeSignupAndBook`: profile, ggLeap `/users/create`, then the booking.
- **Desktop:** the same content in a centred dialog 480 px wide with the 16 px cut.

**C4. Booked** · `/[locale]/book/done/[id]` · canvas

- **Purpose:** proof, and what happens next.
- **Behaviour:** the three lines use live values (reminder time, no-show minutes). Without WhatsApp consent the first line reads "حجزك محفوظ في حجوزاتي." / "Your booking is saved under My bookings."
- **States:** confirmed; confirming; failed (headline "ما زبط الحجز" with the reason and "جرّب مرة ثانية"); not yours (404).
- **Reads:** the customer's own booking. **Writes:** nothing.

**C5. Sign in** · a sheet opened from the account button, or "Sign in" on desktop

- **Layout:** headline "أهلاً من جديد" / "Welcome back."; the Google button; the Facebook button when on; one muted line, "أول مرة؟ احجز محطة وبنتعرّف عليك بالطريق." / "First time? Book a station and we'll set you up on the way."
- **States:** idle; returning from Google; failed ("ما زبط الدخول. جرّب مرة ثانية.").

**C6. Account** · `/[locale]/account`

- **Purpose:** balance, coins and level at a glance; the way into everything else.
- **Layout, top to bottom:** back and language in the header. Greeting, "أهلاً رامي". The **level card**: charcoal, 16 px cut, the amber glow ring because this level is the lit one; "LEVEL 3 · PRO" in Chakra Petch Bold Italic, white; a bar of 20 slanted segments with 45° ends, white when filled and metal when not; under it "12,450 / 20,000" and "باقيلك 7,550 كوينز لـ Glitcher". Two tiles side by side: "الرصيد" with the balance in ILS, "الكوينز" with spendable coins; numbers 28 px. The next booking as a strip: day, time, its station chips in amber, "تفاصيل". Then rows 52 px tall: حجوزاتي, المكافآت والمستويات, السجل, الإشعارات, معلوماتي, زورنا. Sign out as a text button.
- **States:** loading; no ggLeap account yet (the level card is replaced by "احجز أول محطة عشان يتفعّل حسابك وتبلّش تجمع كوينز" and the button "احجز"); values stale ("آخر تحديث 14:05"); balance failed (a dash and a retry); offline (cached values with their time).
- **Reads:** `profiles`, `gg_users` (refreshed on open, at most once a minute), `levels`, the next booking. **Writes:** nothing.

**C7. My bookings** · `/[locale]/account/bookings` and `/[id]`

- **Layout:** a two-part filter, "الجاية / السابقة". One card per booking: date, time range, zone, station chips, booking code, and a status tag only when it is not plain confirmed ("عم نأكّد", "انلغى", "ما وصلت"). Upcoming cards carry "الغي الحجز". The first time, a card on top offers push (section 8.3).
- **Cancel dialog:** "تلغي حجز الخميس 20:00؟ المحطات بترجع فاضية لغيرك." Inside the late window it adds "الإلغاء هلّأ بينحسب إلغاء متأخر."
- **States:** loading; empty ("ما عندك حجوزات جاية." with "احجز محطة"); cancelling; cancel failed; offline (read-only).
- **Reads:** own `bookings`. **Writes:** `cancelBooking`.

**C8. Rewards and levels** · `/[locale]/rewards` · open to visitors

- **Layout:** headline "اطلع لفل" / "Level up." The level card when signed in. The ladder: five rows numbered 01 to 05 as on the member card, each with the name, "من 6,000 كوينز", and its perks; the current row has the glow ring, passed rows a white bar, locked rows muted text. "هداياك": each unlocked gift with "استلمها من الكاونتر" or "استلمتها 12/11". Three plain lines on how coins work.
- **States:** loading; visitor ("سجّل دخول لتشوف مستواك"); no ggLeap account; error.
- **Reads:** `levels`, `rewards`, `reward_claims`, `profiles`. **Writes:** nothing.

**C9. History** · `/[locale]/account/history`

- **Layout:** a two-part filter, "اللعب / المشتريات". Rows: date, what (station or item), length or amount. Twenty per page.
- **States:** loading; empty ("لسا ما في إشي هون. أول جلسة إلك بتبين هون."); error with retry; stale.
- **Reads:** `GET /sessions/get-user-sessions` and `GET /transactions/history` through a server action, cached in `gg_transactions` for 5 minutes.

**C10. Notifications** · `/[locale]/account/notifications`

- **Layout:** a device card with one of five states (section 8.3), then one switch per event: الحجز قرّب يبلّش, طلعت لفل, مكافأة جديدة, الرصيد قرّب يخلص, البطولات. Below, WhatsApp: one switch for confirmation and reminder, and the number they go to.
- **Reads and writes:** `notification_prefs`, `push_subscriptions`, `profiles.whatsapp_opt_in`.

**C11. My details** · `/[locale]/account/profile`

- **Layout:** name; mobile (changing it asks for WhatsApp consent again); language; PC username, read-only; "نسيت كلمة سر الجهاز؟" which confirms, then calls `/users/reset-password`; "احذف حسابي" in `danger` text, with a dialog that says the balance and PC account are closed at the counter.
- **States:** saving; saved; field errors; reset sent; reset limit reached (3 an hour).
- **Writes:** `profiles`; `resetPcPassword`; `requestAccountDeletion`.

**C12. Visit** · `/[locale]/visit`

- **Layout:** headline "زورنا"; address; opening hours for the week with today in white and the rest muted; "افتح الخريطة"; the counter's phone and WhatsApp; three to six venue photos in 16 px cut frames.
- **Reads:** `opening_hours`, `closures`, contact fields in settings.

**C13. Install prompt** · a sheet shown once, on My bookings after the first confirmed booking. Android and desktop: "نزّل GLITCH على شاشتك" with one button. iPhone: the two Add to Home Screen steps. Never on the booking path.

**C14. System pages:** offline page from the service worker (the symbol, "ما في إنترنت", and the next booking from cache); 404 ("هاي الصفحة مش موجودة" with "احجز"); error boundary; `/privacy`; `/delete-account` (Meta requires both).

### 6.4 Admin screens

All under `/[locale]/admin`. Same tokens. Panels are charcoal with the 16 px cut; tables have 48 px rows, a sticky header and Chakra Petch numbers. One amber button per screen. Destructive actions are `danger` outlines and always name the thing in the confirm dialog. Desktop has a text-label rail on the start side; a phone gets the same list as a sheet, because staff will use a phone or tablet at the counter.

| # | Screen | Purpose and layout | Reads | Writes |
|---|---|---|---|---|
| A1 | Today | The floor map with every zone lit, beside "الجايين": arrivals for the next 2 hours (time, name, phone, stations, Arrived, Cancel) and alerts. Tapping a station opens a drawer: live state, who is on it, today's bookings, and the actions Block (1 h, 2 h, until unblocked), Unblock, Start PS5 session, Stop session, Mark arrived, Release seat. | `station_live`, `station_occupancy`, `bookings`, `gg_machines`, `gg_consoles`, `console_sessions`, `sync_conflicts` | Blocks, check-in, `/consoles/user-action`, cancel |
| A2 | Bookings | Filter by day, status, zone; search by name, phone or code. Detail drawer with the booking's history, Move seat (pick a free seat on a small map), Change time, Cancel with reason, Resend WhatsApp. "حجز جديد" books for a customer found by phone, or for a guest (name and phone). | `bookings`, `profiles`, `audit_log` | Booking create, update, cancel |
| A3 | Customers | Search; table of name, phone, username, level, balance, coins, strikes. Detail: bookings, gifts (mark as collected), Top up, Reset PC password, Link an existing ggLeap account, Pause online booking. Owners also change roles and set a level by hand with a reason. | `profiles`, `gg_users`, `bookings`, `reward_claims` | `profiles`, `reward_claims`, ggLeap reset |
| A4 | Top-up | A dialog from the customer: amount keypad with 20, 50 and 100 ILS shortcuts; payment method (Cash by default); note. A second step confirms "ضيف 50 ₪ لرصيد rami_k؟", then shows the new balance. Staff limit 500 ILS per top-up; owners unlimited; reductions are owner-only with a reason. | `gg_users` | `/users/add-balance`, `audit_log` |
| A5 | Stations | The 41 stations: label, zone, linked ggLeap device (chosen from unlinked devices), active switch, current blocks. An unlinked station cannot be booked and is listed in a banner. | `stations`, `gg_machines`, `gg_consoles` | `stations` |
| A6 | Prices | By zone: hourly; PS5 rows for 1 to 4 controllers; whole room; packages. Each row shows the linked ggLeap offer or game pass and its price. A mismatch is outlined in `danger`: "ggLeap: 12 ₪ · عنّا: 10 ₪" with "استعمل سعر ggLeap". | `prices`, nightly ggLeap price read | `prices`; ggLeap if the API allows |
| A7 | Levels and rewards | Five rows: names, threshold, linked ggLeap group, discounts, gifts. Changing a threshold previews "12 زبون بيطلعوا لفل" before saving. | `levels`, `rewards`, `/user-groups/list` | `levels`, `rewards` |
| A8 | Booking rules | The settings of section 5.1 in groups, each with unit and limits; the opening-hours editor; closed dates. | `settings`, `opening_hours`, `closures` | Same |
| A9 | Messages | WhatsApp template status; the last 50 sends with delivery state; test send; announcement composer (Arabic and English, publish time). | `notifications`, `announcements` | `announcements` |
| A10 | Staff | Staff and owners; invite by Google email; link to a ggLeap employee; remove. | `profiles` | `profiles.role` |
| A11 | Audit log | Filter by person, action, date; before and after values; CSV export. | `audit_log` | None |
| A12 | System health | Last run of each job; ggLeap calls used today out of 10,000; outbox queue and dead items with Retry; conflicts with Resolve; unlinked devices; the time check; the switches. | `gg_sync_state`, `ggleap_outbox`, `sync_conflicts` | `settings` switches |

**States on every admin screen:** loading skeleton; empty with one sentence; action error inline where the action was taken; a red bar when the live sync is more than 2 minutes old; read-only when offline; "staff only" for customers.

**Roles**

| Screen | Staff | Owner |
|---|---|---|
| A1 Today, A2 Bookings, A3 Customers, A4 Top-up (within the limit) | Yes | Yes |
| A5 Stations | View, block and unblock | Edit |
| A6 Prices, A7 Levels, A8 Rules | View | Edit |
| A9 Messages | View | Edit and send |
| A10 Staff, A11 Audit log | No | Yes |
| A12 Health | View | Switches and retries |

## 7. Coins and levels

A customer's level comes from `profiles.lifetime_coins`, a number our app keeps by watching ggLeap's coin balances. It only ever goes up, so spending coins never lowers a level.

### 7.1 How lifetime coins are counted

| Option | How | Accuracy | Use |
|---|---|---|---|
| A. Polling ledger | Every 5 minutes read `/coins/all-balances`. For each linked customer compare with the last balance seen: a rise is an `earn` row and adds to the lifetime total; a fall is a `spend` row and changes nothing. | Exact, except when a customer earns and spends inside the same 5-minute gap: the earning in that gap is missed. At 1 coin a minute that is at most 5 coins per redemption. It never over-counts. | **Launch default.** Needs only endpoints already confirmed. |
| B. An all-time figure from ggLeap | If spike S3 finds one in `/leaderboards/coins` or the user record | Exact | If found: each night set lifetime to the larger of ours and ggLeap's |
| C. Coin events from `/transactions/search` or `/activity-logs` | If S3 finds coin earnings there | Exact, per event | If found: an admin "Recount" button that rebuilds one customer's total |
| D. Recompute from play time × rate | Multiply sessions by the earning rate | Wrong whenever the owners change the rate or a multiplier; misses tournament coins | Not used |

Rules for the ledger:

- **Baseline.** When a profile is first linked to a ggLeap account, a `baseline` row records the current balance and lifetime starts there. GLITCH is new, so almost everyone starts at zero.
- **Tournament coins** added by staff in ggLeap appear as a rise and count.
- **Outages.** After a gap in polling the net rise still counts; only spending inside the gap can hide earnings.
- **Corrections.** An owner can add an `adjust` row with a reason. It is written to the audit log.
- **Never down.** `level_id` is the higher of the current level and the level for `lifetime_coins`.

### 7.2 Starting thresholds and rewards

These assume the owners set ggLeap's base rate to 1 coin a minute (Settings, Loyalty System, Coin Configuration). For another rate, scale the thresholds by the same factor.

| Level | From | About | Standing perks, applied by the ggLeap group | Gift, collected once at the counter |
|---|---|---|---|---|
| 01 Rookie | 0 | First visit | Member account | A GLITCH sticker |
| 02 Player | 1,200 | 20 hours | 5% off play | A free drink |
| 03 Pro | 6,000 | 100 hours | 10% off play, 5% off the snack bar | 1 free hour |
| 04 Glitcher | 20,000 | 333 hours | 15% off play, 10% off the snack bar, 1 free hour every month | A GLITCH cap or tee |
| 05 Legend | 50,000 | 833 hours | 20% off play, 15% off the snack bar, 2 free hours every month | The team jersey, and a name on the Legends board |

- **Pace.** Someone playing 9 hours a week reaches Player in 2 weeks, Pro in 11 weeks, Glitcher in about 9 months and Legend in under 2 years. At 20 hours a week, Legend takes about 10 months.
- **Fit with the brand.** The brand book's sample card, Level 3 Pro at 12,450 of 20,000, sits exactly on this ladder.
- **Where perks live.** Discounts are the ggLeap group's `OfferDiscountRate` and `ProductDiscountRate`. Monthly free hours are a game pass the group awards automatically. Gifts are ours: `rewards` and `reward_claims`, marked as collected by staff.
- **Coins on PS5.** Coins are earned on PCs only, as ggLeap is set up today. The rewards page says so in one line.

### 7.3 What happens on a level-up

1. The coins job writes the ledger and updates `lifetime_coins`.
2. If the total has passed the next threshold, one transaction sets the new `level_id`, unlocks that level's gifts in `reward_claims`, and queues an outbox row and the pushes.
3. The outbox calls `POST /user-groups/apply-free-group` with the customer and the level's `ggleap_group_uuid`. It retries hourly for a day; after that the customer appears on the health screen under "انقله بـ ggLeap بإيدك" / "Move in ggLeap by hand".
4. The customer gets the push "طلعت لفل. صرت Pro." and, when the level includes a gift, "مكافأة جديدة".
5. The next time they open the account screen, the level card plays once: the bar fills, the new name appears and the glitch bars sweep. With reduced motion the new state simply shows.
6. Staff see the level beside the name in arrivals and on the customer page.

A jump over several levels at once (a tournament prize) applies only the highest group and unlocks every gift on the way. When owners edit thresholds, everyone is recomputed and nobody moves down.

### 7.4 Wallet card (later phase)

The data is ready from day one: name, level, lifetime coins and a member number. The pass itself needs an Apple Developer account and a Google Wallet issuer account, so it waits until after launch.

## 8. Notifications

WhatsApp carries the two messages a customer must not miss; web push carries the rest. Both are queued in `notifications` and sent by the tick, so a slow provider never slows a booking.

### 8.1 WhatsApp

- **Setup.** WhatsApp Cloud API, one phone number, a permanent system-user token in `WHATSAPP_TOKEN`. Two templates, category Utility, each in `ar` and `en`. The language follows `profiles.locale`.
- **Consent.** Sent only when `whatsapp_opt_in` is true. The time of consent is stored.
- **Numbers.** A local 05X number is stored as +970. If Meta answers that the number is not on WhatsApp, the send is retried once with +972, and the form that worked is kept in `whatsapp_e164`.
- **Timing.** The confirmation goes when the booking becomes `confirmed`. The reminder goes `reminder_minutes_before` the start; it is skipped when the booking was made less than that time plus 15 minutes ahead, or was cancelled.
- **Delivery.** Meta's webhook (`/api/whatsapp/webhook`, signature checked) updates each row to sent, delivered, read or failed. A failed send is retried once after a minute for temporary errors only.
- **No duplicates.** `notifications` is unique on booking, type and channel.

**Template ****`booking_confirmed`**

Arabic:

```
مرحبا {{1}}، حجزك في GLITCH تأكّد.
المحطات: {{2}}
الموعد: {{3}}، من {{4}} لـ {{5}}
رقم الحجز: {{6}}
الدفع عند الكاونتر لما توصل. إذا تأخرت أكثر من {{7}} دقيقة، الحجز بيتلغى لحاله.
```

English:

```
Hi {{1}}, your GLITCH booking is confirmed.
Stations: {{2}}
When: {{3}}, {{4}} to {{5}}
Booking code: {{6}}
Pay at the counter when you arrive. If you're more than {{7}} minutes late, the booking cancels itself.
```

Sample values for Meta's review: رامي · VIP 1: 20، 21، 22 · الخميس 19 تشرين الثاني · 20:00 · 22:00 · G7K4QD · 15. Button: "حجوزاتي" / "My bookings", opening `https://glitch.ps/b/{{1}}` with the booking code.

**Template ****`booking_reminder`**

Arabic:

```
تذكير من GLITCH: حجزك اليوم الساعة {{1}}.
المحطات: {{2}}
بنستناك عند الكاونتر. إذا مش جاي، الغي الحجز من حسابك عشان غيرك يلعب.
```

English:

```
GLITCH reminder: your booking starts today at {{1}}.
Stations: {{2}}
See you at the counter. Can't make it? Cancel from your account so someone else can play.
```

Same button. Both templates stay Utility because they describe a booking the customer made, carry no offer and no emoji, and never start or end with a variable.

### 8.2 Web push events

| Event | Sent when | Arabic | English |
|---|---|---|---|
| Booking about to start | `push_starting_minutes_before` the start | حجزك بيبلّش بعد 10 دقايق. المحطات 20، 21، 22. | Your booking starts in 10 minutes. Stations 20, 21, 22. |
| Booking changed | Confirmed after a wait; cancelled by staff or ggLeap; released as a no-show | حجزك انلغى لأنك ما وصلت خلال 15 دقيقة. | Your booking was released because you didn't arrive within 15 minutes. |
| Level up | `level_id` rises | طلعت لفل. صرت Pro. | Level up. You're Pro now. |
| Reward unlocked | A gift is unlocked | مكافأة جديدة: ساعة لعب ببلاش. استلمها من الكاونتر. | New reward: 1 free hour. Collect it at the counter. |
| Low balance | A poll sees the balance fall under `low_balance_threshold_ils`; at most once a day | رصيدك 8 ₪. عبّيه من الكاونتر قبل جلستك الجاية. | Your balance is 8 ILS. Top up at the counter before your next session. |
| Tournament | An owner publishes an announcement | The announcement's Arabic title and body | Its English title and body |

- Each event has its own switch in `notification_prefs`; all start on when the customer allows notifications.
- Tapping a push opens the matching page: the booking, the rewards page, the account, or the announcement.
- "About to start" expires after 10 minutes; the others after 24 hours. A 404 or 410 from a push service deletes that subscription.
- Sending uses the `web-push` library with VAPID keys from the environment.

### 8.3 Opt-in and the iPhone home-screen step

The browser is never asked for permission on page load. The first ask is a card on My bookings after the first booking: "بدك نذكّرك قبل ما يبلّش حجزك؟" with "فعّل الإشعارات". The same control lives on the Notifications screen, whose device card has five states:

| State | What the card says and does |
|---|---|
| Browser can't do push | "هالمتصفح ما بيدعم الإشعارات. تأكيد وتذكير الحجز بيوصلوك على واتساب." |
| iPhone or iPad, not on the home screen | Three steps with drawn icons: "1. دوس على زر المشاركة تحت" · "2. اختار «إضافة إلى الشاشة الرئيسية»" · "3. افتح GLITCH من الشاشة الرئيسية وارجع لهون". Needs iOS 16.4 or later; older phones get the first state. |
| Not asked yet | The amber button "فعّل الإشعارات"; the system prompt opens from that tap. |
| Blocked | How to allow GLITCH again in the phone's settings. |
| On | "الإشعارات شغّالة على هالجهاز" and "وقّفها". |

- **In-app browsers.** A link opened inside Instagram, Facebook or WhatsApp runs in an embedded browser where install and Google sign-in do not work. The app detects these and shows "افتح الصفحة بالمتصفح" / "Open this page in your browser" with the steps, before sign-in is attempted.
- **Manifest.** Name "GLITCH · جلِتش", short name "GLITCH", `display: standalone`, background and theme #0E1416, start URL `/ar/book`, the symbol on night as 192 and 512 px icons plus a maskable one.
- **Service worker.** Caches the app shell, fonts and map geometry; serves the offline page; handles `push` and `notificationclick`. It never caches availability.

## 9. Arabic and English

Arabic is the default and the design source; English is the same screen mirrored. Every page lives at `/ar/…` and `/en/…`.

### Routing

- `next-intl` with a `[locale]` segment. `/` goes to the locale in the `NEXT_LOCALE` cookie, otherwise to `/ar`. The phone's language is not used to guess English.
- The EN / عربي switch keeps the same page and query string, sets the cookie, and saves `profiles.locale` for messages.
- Short links such as `/b/G7K4QD` redirect into the customer's saved locale.

### Direction

- `<html lang dir>` comes from the locale.
- Layout uses logical properties only (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`, `text-start`). A lint rule rejects `pl-`, `pr-`, `ml-`, `mr-`, `left-`, `right-`, `text-left` and `text-right` outside the map folder.
- What does not mirror: the floor map (always left-to-right; only labels follow the language), the 45° cut (always bottom-left, as on the canvas), and the phone, username and password inputs (left-to-right text, aligned to the start side).
- What mirrors: the back arrow, chevrons, the floor buttons' corner, the admin rail.
- Left-to-right runs inside Arabic (times such as 20:00–22:00, station numbers, usernames, PC, PS5, VIP) are wrapped in `<bdi>` so they never flip.

### Fonts

- Self-hosted from the print pack with `next/font/local`, converted to WOFF2 and subset.
- Chakra Petch 500, 600, 700 and 700 italic (Latin and digits); Noto Kufi Arabic 700; IBM Plex Sans Arabic 400, 500, 600.
- Arabic pages preload Noto Kufi 700, Plex 500 and Chakra 700 (for numbers). English pages preload Chakra 600 and 700 italic. The rest load on demand with `font-display: swap`.
- Sizes follow the design system: Arabic headline 34/52, English headline 40/40, Arabic UI 16/26, English UI 16/22.

### Numbers, dates and counts

One module, `src/i18n/format.ts`, formats everything.

| Thing | Arabic | English |
|---|---|---|
| Digits | Western (`ar-PS-u-nu-latn`) | Western |
| Time | 20:00 | 20:00 |
| Date | الخميس 19 تشرين الثاني | Thursday 19 November |
| Near days | اليوم، بكرا | Today, Tomorrow |
| Money | 50 ₪ | ₪50 |
| Station numbers | 07 | 07 |
| Counts | محطة وحدة، محطتين، 3 محطات، 11 محطة | 1 station, 3 stations |

A unit test asserts the Levantine month names, so a change in the server's locale data is caught. Counts use ICU plural forms (one, two, few, many) in the message files, matching the canvas.

### Where translations live

| Kind | Stored in | Edited by |
|---|---|---|
| Interface text | `messages/ar.json` and `messages/en.json`, keyed by screen (`book.title`). The canvas strings are copied in as the seed. Keys are typed: a missing key fails the build, and CI fails when the two files' keys differ. | The owner asks Claude to change a key in both files |
| Names and content the owners manage (zones, levels, rewards, prices, announcements) | `_ar` and `_en` columns | The admin panel; both languages are required to save |
| WhatsApp templates | Meta's WhatsApp Manager; the approved text is kept in `docs/whatsapp-templates.md` | Submitted to Meta by the owner |

### Voice

Everyday Palestinian Arabic, short and direct, as on the canvas. Fixed words: محطة (station), جهاز (console), يدّ (controller), فاضية (free), محجوزة (booked), عم يلعب حدا (playing), الكاونتر (counter), الرصيد (balance), كوينز (coins), لفل (level), مكافأة (reward). Level names stay in English in both languages, like VIP and PS5; `name_ar` exists if the owners want Arabic names later.

## 10. Security and privacy

The browser holds no secret and can change nothing important by itself: every write that matters runs in server code, is checked again there, and is backed by Row Level Security.

### Sign-in and roles

- Supabase Auth with Google and Facebook (PKCE). The session is an httpOnly cookie handled by `@supabase/ssr`. The app has no passwords of its own.
- Three roles in `profiles.role`: customer, staff, owner. Admin layouts and every admin server action check the role on the server; RLS repeats the check in the database.
- The first owners come from the `OWNER_EMAILS` environment variable at first sign-in. Staff are invited by Google email on the Staff screen (`staff_invites`), and the role is applied when they first sign in.
- Each staff member signs in with their own Google account, also on a shared counter tablet, so the audit log names a person.

### Secrets

| Secret | Lives in | Used by |
|---|---|---|
| `GGLEAP_AUTH_TOKEN` | Vercel, Production only | ggLeap client |
| `SUPABASE_SECRET_KEY` | Vercel | Server code only |
| `WHATSAPP_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | Vercel | Sending and the webhook |
| `VAPID_PRIVATE_KEY` | Vercel | Web push |
| `JOB_SECRET` | Vercel and Supabase Vault | The tick |
| Google and Facebook client secrets | Supabase Auth settings | Sign-in |

- Only four values are public (`NEXT_PUBLIC_`): the Supabase URL, the publishable key, the VAPID public key and the site URL.
- `src/lib/env.ts` validates all of them with Zod at start. Server modules import `server-only`, so a secret cannot be bundled for the browser. CI runs a secret scan.
- `/api/jobs/tick` accepts only `Authorization: Bearer <JOB_SECRET>`. The WhatsApp webhook checks `X-Hub-Signature-256`.
- A rotation guide for each secret is in `docs/RUNBOOK.md`.

### Phone numbers and consent

- The sign-up screen collects the name and mobile number and states why: the booking, and the PC account at GLITCH.
- WhatsApp messages need the consent tick. The tick's time is stored, and it can be withdrawn on the Notifications screen.
- Name and phone go to ggLeap with the account and the booking; the privacy page says so and names Google, Meta and ggLeap.
- Staff see phone numbers; customers never see each other's data. Logs show only the last three digits.
- PC passwords pass through to ggLeap once and are never stored, queued or logged.
- No age, ID or address is collected.
- Kept for: notifications 90 days; cancelled bookings 1 year; audit log 2 years. A deletion request disables the profile at once and removes the name and phone after 30 days; the ggLeap account and any balance are closed by staff at the counter.

### Rate limiting

Counters live in `private.rate_limits` and are checked by `private.hit(key, limit, window)`. No extra service.

| Action | Limit |
|---|---|
| Create a booking | 5 per 10 minutes per customer |
| Hold stations | 5 per 10 minutes per IP |
| Check a username | 20 per minute per IP |
| Complete sign-up | 5 per hour per IP |
| Reset the PC password | 3 per hour per customer |
| Cancel a booking | 10 per hour per customer |
| Top up a balance | 30 per hour per staff member |

Every server action validates its input with Zod, takes the customer's id from the session and never from the request, and recomputes rules and prices on the server.

### Audit log for staff actions

- Written in the same step as the action: who, role, what, on whom, the values before and after, the amount, the IP and the device.
- **Balances:** every top-up and adjustment records the amount, method, customer, the balance before and after, ggLeap's answer, and the result (done, failed, unknown). The call carries the staff member's `EmployeeUuid`, so ggLeap's own log matches ours.
- **Also logged:** bookings made, moved or cancelled by staff; blocks; PS5 start and stop; role changes; level changes by hand; edits to prices, rules, levels and rewards; PC password resets; ggLeap account links.
- **Append-only.** A trigger rejects updates and deletes, also for the service key. Owners read it on the Audit log screen and can export it.

### Browser hardening

A strict Content Security Policy (own origin and Supabase only), HSTS, no framing, and `Referrer-Policy: strict-origin-when-cross-origin`.

## 11. Quality

A change merges only when the automated checks pass: types, tests, accessibility and the performance budget. `ACCESSIBILITY.md` is the acceptance list for every screen, admin included.

### 11.1 Accessibility

The items already in the design (contrast, focus ring, not colour alone, labels, 44 px targets, form errors, reduced motion) are re-checked by the automated run. The six items a mockup could not show are built and tested like this:

| # | Requirement | How it is built | How it is tested |
|---|---|---|---|
| 1 | Text up to 200% | `rem` units; the header, sheet and bottom bar grow instead of clipping | End-to-end test with the root font at 200% on C1 to C4: no clipped or overlapping text |
| 2 | 320 px phones | Filters wrap, the map shrinks, the button drops under the summary | Screenshots at 320 × 568 in both languages |
| 3 | Focus trap in the sheet | One `Sheet` component: background inert, Tab cycles inside, Escape closes, focus returns to Continue | Keyboard test |
| 4 | Booked and playing stations | `aria-disabled="true"`, `tabindex="-1"`, kept in the accessibility tree with a full label | Snapshot of accessible names; axe |
| 5 | Browser zoom stays free | No `user-scalable=no`; the map sets only `touch-action: manipulation` | Lint rule on the viewport tag; manual pinch |
| 6 | Screen readers | Same labels as the canvas, in the page language | Manual script in `docs/a11y-test-script.md` with VoiceOver and TalkBack, Arabic and English, in Phase 6 |

axe runs on every screen in both languages inside the end-to-end suite. One serious finding blocks the merge.

### 11.2 Performance budgets

Measured on the booking page in Arabic with Lighthouse's mobile profile (about 1.6 Mbps, 4× slower CPU), and again at 3G speed (750 kbps).

| Measure | Budget |
|---|---|
| Largest contentful paint | 2.5 s on the mobile profile; 4.0 s at 3G |
| Interaction to next paint | 200 ms; a tapped seat turns amber within 100 ms |
| Layout shift | 0.05 |
| JavaScript for the booking page, first load | 170 KB compressed |
| Fonts needed for first paint | 160 KB (three files) |
| Map geometry and component | 30 KB |
| Whole first visit | 450 KB |
| Repeat visit with the service worker | 80 KB |
| Booking action, 95th percentile, including ggLeap | 1.5 s |
| A seat change reaching other open maps | 2 s |
| One tick | 10 s |

How the budgets are met:

- Pages are server components. On the booking page only the map and the sheet run in the browser.
- The map's zoom is a CSS transform. `motion` is loaded lazily (`LazyMotion`) and used for the sheet's drag and the level-up moment only.
- Admin code is never in a customer bundle.
- Photos appear only on the Visit page, as AVIF, lazy-loaded.
- Lighthouse CI runs on every pull request with these numbers as failing thresholds.

### 11.3 Testing

| Layer | Tool | What it proves |
|---|---|---|
| Unit | Vitest | Time (business day, midnight, daylight-saving days), slots, the state rules of 5.2, phone formats, plural forms, level maths, the coin ledger, the limiter, the estimate |
| Database | Vitest against local Supabase | 50 parallel `book_stations` calls give exactly one booking; holds expire; the RLS table of section 3 for all four roles; the audit log cannot be changed |
| ggLeap client | Vitest against the fake | JWT renewal, one retry on 401, slowing down near the quota, a timeout followed by adoption with no duplicate, schema failures |
| Jobs | The tick against the fake, with its clock controlled | No-shows, reminders, the six reconciliation rules, level-ups |
| End to end | Playwright at 390 × 844 Arabic, 320 × 568 Arabic, 1440 × 900 English | Book PCs; book a PS5 with controllers; first-booking sign-up; two browsers on one seat; cancel; no-show; whole room; an admin block appearing on a customer's map; top-up including the unknown case; PS5 start and stop; language switch keeps the selection |
| Visual | Playwright screenshots | The map in six filter states, two languages, phone and desktop, against baselines approved beside the canvas |
| Contract | `pnpm gg:contract` | Live read-only ggLeap responses still match the schemas |
| By hand | Real phones | The screen-reader script; a low-end Android and an iPhone on mobile data; a staff rehearsal |

### 11.4 Deploying and rolling back

| Environment | App | Database | ggLeap |
|---|---|---|---|
| Local | `pnpm dev` | Local Supabase | Fake |
| Preview | A Vercel preview per pull request | A free Supabase project, "staging" | Fake, mounted in the app |
| Production | glitch.ps | Supabase Pro, Frankfurt | Live |

- **Deploy.** A merge to `main` runs the checks, applies new migrations to production with the Supabase CLI, then Vercel builds and promotes.
- **Migrations** add first and remove later, in separate releases, so the previous deployment still runs on the new schema.
- **Roll back the app:** Vercel's Instant Rollback to the previous deployment, one click.
- **Roll back data:** a forward fix. Supabase's daily backups cover disasters; a manual dump is taken before any risky migration.
- **Switches without a deploy:** `booking_enabled`, `whatsapp_enabled`, `push_enabled` and `sync_enabled` on the health screen.
- **After each release:** the contract check, then one real booking and cancel with `glitch_test`, then the health screen all green. The steps are in `docs/RUNBOOK.md`.
- **Watching it:** the health screen; a push to the owners when any job has failed for 5 minutes during opening hours; Vercel's logs; `/api/health` for an uptime ping.

## 12. Build phases

Seven phases in order. Each ends with checks the owner can do by hand on a phone, at a GLITCH PC and in the ggLeap admin. Task numbers refer to section 13.

### Phase 0 · ggLeap spikes and foundations (T-001 to T-012)

The spikes come first because four later decisions depend on them. In parallel the repo, tokens, fonts, both languages, the ggLeap client, the fake and the 30-second tick are set up.

- `SPIKE-REPORT.md` answers S1 to S11, each with the approach taken, and the owner has read its one-page summary.
- The test booking made during the spike appeared in the ggLeap admin and was removed again.
- ggLeap's Settings, API, API usage shows the spike's calls and the plan's limits.
- The preview link opens a page in Arabic in GLITCH's fonts and colours, and the EN button flips it to English.

### Phase 1 · The live map (T-013 to T-022)

The Version 2 map for real, read-only, fed by ggLeap.

- On a phone the whole center shows, both floors side by side. PC or PS5, then Regular or VIP, light the right zones and the map zooms in.
- The VIP filter powers the room on and frames it with amber brackets; everything else dims.
- Beside the canvas's Version 2 page, the phone and desktop screens show no difference.
- Log in at PC 07: within a minute, 07 is grey on the map. Log out: it is free again.
- Start a PS5 session in ggLeap: that sofa turns grey.
- With "reduce motion" on, nothing flickers and the zoom is instant.
- In the admin, every one of the 41 stations is linked to a ggLeap device.

### Phase 2 · Booking, end to end (T-023 to T-036)

Sign-in, first-booking sign-up, the booking itself, confirmation, My bookings, cancel, no-show, WhatsApp.

- With a new Google account, book seats 20, 21 and 22 for tomorrow at 20:00. The ggLeap admin shows a new customer with the chosen username and one booking with three PCs.
- That username and password log in at a GLITCH PC.
- The WhatsApp confirmation arrives in Arabic within a minute, and the reminder one hour before.
- Two phones pick the same seat and press Book together: one books, the other is asked to pick another seat.
- Book a PS5 with 3 controllers: ggLeap shows the console booking; our admin shows 3 controllers.
- Book all of VIP room 1 in one go.
- Cancel from My bookings: the seat is free on the map in seconds and gone from ggLeap within a minute.
- Book and do not come: 15 minutes after the start, the booking is released and marked "ما وصلت".
- Make a booking in the ggLeap admin: within a minute those seats are hatched on our map.
- Pick a time on another day in the sheet, go back to the map: it shows that day's free seats.

If WhatsApp approval is late, this phase ships with the WhatsApp switch off; the booking flow does not wait for it.

### Phase 3 · Admin for the counter (T-037 to T-047)

- Staff see Today with the next arrivals. A customer who opens `/admin` is refused.
- Block PC 05: customers see it as booked. Unblock: free.
- Top up 20 ILS: the balance in ggLeap rises by 20, and the audit log shows the amount and the staff member.
- Start a PS5 session for a booking from Today; ggLeap shows the console in use; stop it.
- Move a booking to another seat: ggLeap shows the new seat.
- Book for someone at the counter by their phone number.
- Link a ggLeap account that staff created earlier to a customer's profile.

### Phase 4 · Account, coins, levels, push, install (T-048 to T-058)

- The account shows the same balance and coins as ggLeap.
- Give the test customer coins in ggLeap to pass 1,200: within 5 minutes the level is Player, a push arrives, and the customer's group in ggLeap has changed.
- Mark the gift as collected in the admin: the customer sees it as collected.
- Install on an Android phone from the prompt and on an iPhone with Add to Home Screen. Allow notifications. The "about to start" push arrives 10 minutes before a booking.
- In airplane mode the app opens to the offline page and shows the next booking.
- "Forgot PC password" works from My details.

### Phase 5 · Owner controls (T-059 to T-066)

- Set the minimum booking to 2 hours: the sheet no longer goes below 2 hours.
- Set no-show to 20 minutes: the confirmation screen and the WhatsApp message say 20.
- Change the PC hourly price: the Prices screen flags the difference until ggLeap matches.
- Change the Player threshold: the preview says how many customers move up; save.
- Publish a tournament announcement: the push arrives.
- Invite a staff member: they sign in and see staff screens only.
- Turn the booking switch off: customers see the paused message and the map still works.

### Phase 6 · Hardening and launch (T-067 to T-072)

- The screen-reader script passes on an iPhone with VoiceOver and an Android phone with TalkBack, in both languages.
- Lighthouse on the booking page is inside every budget in section 11.2.
- The load test puts 50 people on one seat and produces one booking.
- One week of staff-only use ends with no unresolved conflict on the health screen.
- glitch.ps is live; Google's sign-in screen shows the GLITCH name; both WhatsApp templates are approved; the station numbers on screen match the signs.
- The owner has rehearsed three runbook steps: roll back a release, switch booking off, replace the ggLeap token.

### After launch

Facebook sign-in (one switch, when Meta approves), Wallet cards, ggLeap challenges and leaderboards, the customer price estimate, a WhatsApp cancellation template, reports.

## 13. Task list for Opus 5.5

72 tasks in build order. Each is one focused session and one pull request. Do them in order unless a task says it can run alongside another. Before each task, read `CLAUDE.md`, the sections of this plan the task names, and the canvas page "Version 2 (19 Nov)" for anything visual.

### Repo structure

```
glitch/
  CLAUDE.md                      rules for every session (kept short)
  messages/ar.json, en.json      interface text
  public/                        icons, manifest assets
  src/
    app/
      [locale]/
        layout.tsx               html lang and dir, fonts
        (customer)/
          book/page.tsx          C1 + C2
          book/signup/page.tsx   C3
          book/done/[id]/page.tsx  C4
          account/...            C6, C7, C9, C10, C11
          rewards/page.tsx       C8
          visit/page.tsx         C12
          privacy/, delete-account/
        admin/...                A1 to A12
      api/jobs/tick/route.ts
      api/whatsapp/webhook/route.ts
      api/map/state/route.ts
      api/health/route.ts
      api/fake-ggleap/[...path]/route.ts   preview only
      auth/callback/route.ts
      b/[code]/route.ts          short link
      manifest.ts
    features/
      map/        geometry.ts, FloorMap.tsx, StationButton.tsx, ZoneButton.tsx, camera.ts
      booking/    rules.ts, slots.ts, availability.ts, actions.ts, BookingSheet.tsx
      account/, levels/, notifications/, admin/
    server/                      server-only
      ggleap/     client.ts, auth.ts, limiter.ts, schemas.ts, errors.ts, endpoints/
      jobs/       tick.ts, syncLive.ts, syncBookings.ts, syncCoins.ts, outbox.ts, noShow.ts, notify.ts
      db/         server.ts, admin.ts, types.gen.ts
      whatsapp/, push/, audit.ts, rateLimit.ts
    ui/           Button, Segmented, Chip, Stepper, Field, Sheet, Dialog, CutCard, Skeleton
    i18n/         routing.ts, request.ts, format.ts
    lib/          env.ts, time.ts, phone.ts, result.ts
    styles/tokens.css
    fonts/
  supabase/       migrations/, seed.sql, tests/
  tools/          fake-ggleap/, ggleap-spike/
  fixtures/ggleap/
  tests/e2e/
  docs/           ARCHITECTURE.md, RUNBOOK.md, DECISIONS.md, whatsapp-templates.md,
                  a11y-test-script.md, ggleap/SPIKE-REPORT.md
```

### Coding conventions

- **TypeScript strict.** No `any`, no non-null `!` on external data. Zod parses everything that crosses a boundary: forms, server actions, ggLeap, webhooks, environment.
- **Server and browser.** Anything under `src/server` imports `server-only`. Components are server components unless they need state; client components say `"use client"` and stay small.
- **One way to write.** Mutations are server actions in a feature's `actions.ts`. They return `Result<T, AppError>`; `AppError.code` maps to a message key. They never throw to the browser.
- **Database.** Schema changes only through `supabase/migrations`. Every new table gets RLS and a test in the same task. Types are regenerated into `types.gen.ts`.
- **ggLeap.** Only `src/server/ggleap` calls it. Every call names its priority and kind.
- **Time and format.** Dates go through `src/lib/time.ts`; display goes through `src/i18n/format.ts`.
- **Text.** No user-facing string in a component; use message keys, in both files, in the same pull request.
- **Style.** Tailwind with the tokens only; logical properties only; no raw hex; no rounded corners; no icon library.
- **Motion.** Every animation has a `prefers-reduced-motion` branch.
- **Size.** A component file stays under about 200 lines; a function does one thing.
- **Tests.** Each task adds the tests in its row. `pnpm check` (lint, types, unit, database) must pass before a pull request opens.
- **Decisions.** Anything decided while building that this plan did not fix goes into `docs/DECISIONS.md` in one or two lines.
- **Stack versions.** Use the current stable Next.js, Tailwind, `next-intl`, `motion` and Supabase libraries at T-001, pin them, and check each one's current docs before first use.

### Phase 0 · Spikes and foundations

| ID | Goal | Files | Done when | Test |
|---|---|---|---|---|
| T-001 | Scaffold the app: Next.js App Router, TypeScript strict, Tailwind, pnpm, ESLint, Prettier, Vitest, Playwright, GitHub Actions | Repo root, `package.json`, `tsconfig.json`, `eslint.config.mjs`, `.github/workflows/ci.yml`, `CLAUDE.md` | `pnpm dev` and `pnpm check` run on an empty app; CI is green | CI |
| T-002 | Typed environment | `src/lib/env.ts`, `.env.example` | The app refuses to start with a variable missing and names it | Unit |
| T-003 | Tokens, cuts and fonts | `src/styles/tokens.css`, `src/fonts/*`, `src/ui/cut.ts`, `src/app/[locale]/dev/tokens/page.tsx` | The dev page shows every colour, type style and cut equal to the design system; fonts are subset WOFF2 | Screenshot |
| T-004 | Both languages | `src/i18n/*`, `messages/*.json` (seeded from the canvas strings), `src/app/[locale]/layout.tsx`, lint rule | `/ar` and `/en` render with the right `lang` and `dir`; the switch keeps path and query; CI fails on unequal keys | Unit for `format.ts` (dates, digits, plurals); e2e switch |
| T-005 | UI primitives | `src/ui/*`, `src/app/[locale]/dev/ui/page.tsx` | Button, Segmented, Chip, Stepper, Field, Sheet (focus trap), Dialog, CutCard, Skeleton, OfflineBar match the canvas in both directions | Component tests; axe |
| T-006 | First schema | `supabase/migrations/0001_core.sql`, `seed.sql` | `profiles`, `zones`, `stations`, `settings`, `opening_hours`, `closures` exist with RLS; seed has 6 zones, 41 stations and the defaults of 5.1 | RLS tests |
| T-007 | Supabase clients and Google sign-in | `src/server/db/*`, `src/app/auth/callback/route.ts`, the request proxy file | Signing in with Google creates a `profiles` row; the session survives a reload | e2e with a test-user helper |
| T-008 | Spike scripts S1 to S11 | `tools/ggleap-spike/*.ts` | `pnpm spike S1` and the rest run against the live account, save raw responses under `fixtures/ggleap/`, and clean up | Run live with the owner |
| T-009 | Spike report and schemas | `docs/ggleap/SPIKE-REPORT.md`, `src/server/ggleap/schemas.ts`, `docs/DECISIONS.md` | Every question has an answer and a chosen approach; schemas parse every fixture | Unit |
| T-010 | ggLeap client | `src/server/ggleap/*`, `supabase/migrations/0002_gg_private.sql` | A typed function per endpoint in 4.7; shared JWT; limiter; error kinds | Against the fake: renewal, 401, limits, timeouts |
| T-011 | Fake ggLeap | `tools/fake-ggleap/*`, `src/app/api/fake-ggleap/[...path]/route.ts` | All endpoints of 4.7 plus the control routes; same limits and JWT life; responses pass the shared schemas | Its own tests |
| T-012 | The tick | `supabase/migrations/0003_cron.sql`, `src/app/api/jobs/tick/route.ts`, `src/server/jobs/tick.ts` | Postgres posts every 30 s; a call without the secret gets 401; two overlapping ticks do not both run; `gg_sync_state` updates | Integration |

### Phase 1 · The live map

| ID | Goal | Files | Done when | Test |
|---|---|---|---|---|
| T-013 | Device cache and live sync | `supabase/migrations/0004_live.sql`, `src/server/jobs/syncLive.ts` | `gg_machines`, `gg_consoles` and `station_live` follow the fake within one tick; open and closed intervals apply | Job test |
| T-014 | Map geometry as data | `src/features/map/geometry.ts` | Zones, 41 stations and glyph shapes carry the numbers of 6.2 | Unit: counts, no overlaps |
| T-015 | Static map | `src/features/map/FloorMap.tsx`, `StationButton.tsx`, `ZoneButton.tsx`, `Plate.tsx` | `/dev/map` equals `MapV2` for the canvas's sample data, in four station states | Screenshots against baselines |
| T-016 | Camera, filters, floor buttons | `src/features/map/camera.ts`, `useMapView.ts` | Overview, floor and focus views move as on the canvas; state lives in the URL | Unit for camera maths; e2e |
| T-017 | Lit-zone and VIP effects | Same folder | Glitch bars, glow, power-on ripple, brackets, beam on picked stations, VIP PC glow; all with a reduced-motion branch | Screenshots of end states |
| T-018 | Map accessibility | Same folder | Labels, pressed and disabled states, tab order, hit areas and the live selection count match `ACCESSIBILITY.md` | axe; accessible-name snapshot in both languages |
| T-019 | Book page on phones (C1) | `src/app/[locale]/(customer)/book/page.tsx`, `src/features/booking/BookBar.tsx` | Header, title, filters, map, key, summary and button match `MainV2`; one device type per selection; 320 px works | e2e; screenshots |
| T-020 | Book page on desktop | Same page, `BookAside.tsx` | Matches `DesktopV2` | Screenshots |
| T-021 | Realtime and fallback | `supabase/migrations/0005_busy.sql` (`station_busy` and its trigger), `useStationFeed.ts`, `src/app/api/map/state/route.ts` | A change shows on a second browser within 2 s; with the socket blocked, within 30 s; stale line and offline bar appear | e2e with two contexts |
| T-022 | Link stations to ggLeap devices; first health screen | `src/app/[locale]/admin/stations/*`, `admin/health/*` | Each station can be linked to an unlinked device; health shows job times and unlinked devices | e2e |

### Phase 2 · Booking, end to end

| ID | Goal | Files | Done when | Test |
|---|---|---|---|---|
| T-023 | Booking schema and the lock | `supabase/migrations/0006_bookings.sql` | `bookings`, `station_occupancy` with the exclusion constraint, `book_stations`, `hold_stations`, `cancel_booking`, RLS | 50 parallel calls, one winner |
| T-024 | Time and slots | `src/lib/time.ts`, `src/features/booking/slots.ts`, `rules.ts` | Business days, midnight crossing, daylight-saving days and the offset override are handled; rules are shared by browser and server | Unit |
| T-025 | Availability and the reference window | `src/features/booking/availability.ts`, map wiring | The state table of 5.2; time chips and the + button disable correctly; the window line and the nothing-free button work | Unit; e2e |
| T-026 | Booking sheet (C2) | `src/features/booking/BookingSheet.tsx` and parts | Matches the canvas on phone and desktop; whole-room button; all states of C2 | e2e; focus-trap test |
| T-027 | Outbox and booking sync | `supabase/migrations/0007_sync.sql`, `src/server/jobs/outbox.ts`, `syncBookings.ts` | Rules 1 to 4 of 5.7; retry schedule; adoption after a timeout | Job tests with the fake |
| T-028 | `createBooking` for returning customers | `src/features/booking/actions.ts` | Steps of 4.4; idempotent; every error has its message; confirming state | Integration; e2e with two browsers |
| T-029 | Sign-in sheet (C5) and in-app browser guard | `src/features/account/SignInSheet.tsx`, `inAppBrowser.ts` | Google sign-in from any page returns to it; Instagram and Facebook browsers get the guard | e2e; unit for detection |
| T-030 | First-booking sign-up (C3) | `src/app/[locale]/(customer)/book/signup/page.tsx`, `src/lib/phone.ts`, actions | The behaviour and states of C3; the draft survives the Google round trip; the hold is taken and released | e2e; unit for phones |
| T-031 | Booked screen (C4) and short link | `book/done/[id]/page.tsx`, `src/app/b/[code]/route.ts` | Matches the canvas; live values; confirming and failed states | e2e |
| T-032 | My bookings and cancel (C7) | `account/bookings/*` | Upcoming and past lists; cancel with the late-cancel wording | e2e |
| T-033 | No-show, completion, hold cleanup, check-in | `src/server/jobs/noShow.ts`, `syncLive.ts` | The rules of 5.4 and 5.6 run on the tick | Job tests with the clock |
| T-034 | Notification queue and WhatsApp | `supabase/migrations/0008_notifications.sql`, `src/server/whatsapp/*`, `src/server/jobs/notify.ts`, webhook route, `docs/whatsapp-templates.md` | Confirmation and reminder are queued, sent, and tracked; +970 then +972; no duplicates | Unit with a mocked Graph API; one live send |
| T-035 | Reconciliation rules 5 and 6 | `syncBookings.ts`, health screen | Heads-ups and the nightly audit write their rows | Job tests |
| T-036 | Phase check against the canvas | `tests/e2e/booking.spec.ts`, baselines | The Phase 2 acceptance list passes on the preview; sheet, sign-up and booked screens match their baselines | e2e suite |

### Phase 3 · Admin for the counter

| ID | Goal | Files | Done when | Test |
|---|---|---|---|---|
| T-037 | Admin shell, roles, staff (A10) | `src/app/[locale]/admin/layout.tsx`, `admin/staff/*`, `supabase/migrations/0009_staff.sql` | Rail, role guard, owner bootstrap, invites | e2e role matrix |
| T-038 | Audit log (A11) | `supabase/migrations/0010_audit.sql`, `src/server/audit.ts`, `admin/audit/*` | One helper writes rows; updates and deletes are rejected; screen filters and exports | Database test |
| T-039 | Today (A1) | `admin/page.tsx`, `src/features/admin/Today*.tsx` | Admin map mode, arrivals, alerts | e2e |
| T-040 | Station drawer actions | `src/features/admin/StationDrawer.tsx`, actions | Block, unblock, Arrived, release seat; refusal when a booking is inside the block | e2e; database |
| T-041 | PS5 sessions | `supabase/migrations/0011_console_sessions.sql`, actions | Start and stop through `/consoles/user-action`; expected end; the room label shows "free at" | Integration; e2e |
| T-042 | Bookings list and detail (A2) | `admin/bookings/*` | Filters, search, history, cancel with reason, resend WhatsApp | e2e |
| T-043 | Move seat and change time | Actions, small map picker | The update flow of 4.4, including failure | Integration |
| T-044 | Book for a customer or guest | `admin/bookings/new/*` | By phone lookup or guest name and phone | e2e |
| T-045 | Customers (A3) | `admin/customers/*` | Search, detail, link a ggLeap account, pause booking | e2e |
| T-046 | Top-up (A4) | `src/features/admin/TopUpDialog.tsx`, action | Two-step confirm, limits, audit row, the unknown state and its Check button | Integration with a forced timeout |
| T-047 | Reset PC password | Customer and admin actions | Calls `/users/reset-password`; limited to 3 an hour | Integration |

### Phase 4 · Account, coins, levels, push, install

| ID | Goal | Files | Done when | Test |
|---|---|---|---|---|
| T-048 | Account (C6) | `account/page.tsx`, `refreshMyGgleap` action, `gg_users` migration | Layout and states of C6 | e2e |
| T-049 | Levels schema and level card | `supabase/migrations/0013_levels.sql`, `src/features/levels/LevelCard.tsx` | Five levels and gifts seeded from 7.2; card as described in C6 | Screenshot; unit for level maths |
| T-050 | Coins job and level-ups | `src/server/jobs/syncCoins.ts`, `levels.ts`, outbox op `group_apply` | The ledger rules of 7.1 and the steps of 7.3 | Job tests |
| T-051 | Rewards page (C8) and the level-up moment | `rewards/page.tsx` | Ladder, gifts, visitor state; the one-time animation | e2e |
| T-052 | History (C9) | `account/history/*` | Play and purchases, paged, cached 5 minutes | e2e with the fake |
| T-053 | My details (C11), privacy, deletion | `account/profile/*`, `privacy/`, `delete-account/` | Edits, consent re-ask on phone change, deletion request | e2e |
| T-054 | PWA | `src/app/manifest.ts`, service worker, offline page, install sheet (C13) | Installable on Android and iPhone; offline page shows the next booking | Lighthouse PWA checks; e2e offline |
| T-055 | Push subscription and settings (C10) | `supabase/migrations/0014_push.sql`, `src/server/push/*`, `account/notifications/*` | The five device states; per-event switches | Unit; real phones |
| T-056 | Push events | `notify.ts`, balances job | The six events of 8.2 fire once each with the right text and link | Job tests |
| T-057 | Visit page (C12) | `visit/page.tsx` | Hours, address, contact, photos | Screenshot |
| T-058 | Gifts and level tags in admin | `admin/customers/*`, Today | Mark a gift collected; level shows beside names | e2e |

### Phase 5 · Owner controls

| ID | Goal | Files | Done when | Test |
|---|---|---|---|---|
| T-059 | Booking rules, hours, closures (A8) | `admin/rules/*` | Every setting of 5.1 editable with limits; changes apply to the next booking | e2e |
| T-060 | Prices (A6) and the estimate | `supabase/migrations/0015_prices.sql`, `admin/prices/*`, `src/features/booking/estimate.ts` | Editor; nightly ggLeap read; mismatch flag; estimate line behind its switch | Unit; e2e |
| T-061 | Levels and rewards (A7) | `admin/levels/*` | Edit, preview, recompute; nobody moves down | Unit; e2e |
| T-062 | Messages and announcements (A9) | `admin/messages/*`, `announcements` migration | Template status, send log, test send, tournament push | e2e |
| T-063 | Full health screen (A12) | `admin/health/*` | Budget bar, outbox retry, conflict resolve, time check, switches, owner alert | e2e |
| T-064 | Facebook sign-in behind its switch | Sign-in components | The button appears only when the switch is on | e2e |
| T-065 | Rate limits and headers | `src/server/rateLimit.ts`, `next.config.ts` | The limits of section 10; CSP and the other headers | Integration |
| T-066 | Retention job and audit export | `src/server/jobs/retention.ts` | The retention periods of section 10 | Job test |

### Phase 6 · Hardening and launch

| ID | Goal | Files | Done when | Test |
|---|---|---|---|---|
| T-067 | Accessibility pass | `docs/a11y-test-script.md`, fixes | The six items of 11.1 pass; the manual script is written and run | axe; by hand |
| T-068 | Performance pass | Bundle and font work, Lighthouse CI config | Every budget of 11.2 is met and enforced | Lighthouse CI |
| T-069 | Load and failure tests | `tests/load/*` | 50 on one seat; ggLeap down; quota exhausted; tick stopped; each ends in the designed state | Scripts |
| T-070 | Runbook and docs | `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md` | The owner can follow: roll back, switch off booking, replace a secret, add a station, change a text | Walkthrough with the owner |
| T-071 | Production setup | Vercel and Supabase settings, DNS | Domain, variables, published Google consent, WhatsApp number, cron pointed at production, real labels and device links | Release checklist |
| T-072 | Soft launch, then launch | `settings` | A week of staff-only booking, the fix list closed, the booking switch on for everyone | Phase 6 acceptance list |

## 14. Owner checklist

Three items have long waits outside our control and should start now: Meta Business verification, the WhatsApp number, and the Facebook app review.

| What | Exactly what is needed | Needed by |
|---|---|---|
| ggLeap API token | Generated under Settings, API, Public API (shown once; keep it in a password manager). Note which rate plan is active. | Phase 0 start |
| ggLeap test setup | A test customer `glitch_test`; PC 34 and console P5 free for one hour outside opening hours; the owner present during the spikes | Phase 0 |
| ggLeap devices | All 34 PCs and 7 consoles added and named like their signs; PC groups for corridor and VIP; a console group | Phase 1 |
| Station numbers on the signs | Confirm 01 to 34 and P1 to P7, and which side of each room each number is on. One photo per zone is enough. | Before Phase 1 ends |
| Accounts | A GitHub repository, Vercel Pro, a Supabase organisation with a Pro project in Frankfurt | Phase 0 start |
| Domain | glitch.ps registered, with access to its DNS | Phase 0 if possible (Google and Meta ask for it); Phase 6 at the latest |
| Google sign-in | A Google Cloud project with an OAuth client; consent screen with the GLITCH name, symbol and privacy link; published before launch | Test mode in Phase 0; published in Phase 6 |
| Meta Business verification | A Meta Business portfolio verified with GLITCH's business documents | Start now; needed in Phase 2 |
| WhatsApp number | A number that is **not** in use in the WhatsApp or WhatsApp Business app, able to receive an SMS or a call; display name "GLITCH"; a payment card on the WhatsApp account. Keep the counter's everyday WhatsApp on a different number. | Start now; needed in Phase 2 |
| WhatsApp templates | Submit `booking_confirmed` and `booking_reminder` in Arabic and English from section 8.1 | Phase 2 start |
| Facebook sign-in | A Meta developer app with Facebook Login, the privacy page and the data-deletion page linked, then app review for the email permission | Start in Phase 2; goes live when approved |
| Opening hours and contact | Hours per weekday, closed dates, address, map pin, the counter's phone and WhatsApp | Phase 2 |
| Staff list | Each person's Google email and whether they are staff or owner; their ggLeap employee entries | Phase 3 |
| ggLeap levels | Five customer groups named Rookie to Legend with their discounts; the coin base rate; ggLeap's own no-show release switched off | Phase 4 |
| Levels and gifts | Approve or change the thresholds and rewards in section 7.2; have the gifts in stock | Phase 4 |
| Venue photos | Six or more, landscape, at least 2,000 px wide, after the fit-out | Phase 4 |
| Prices | Per zone per hour; PS5 for 1 to 4 controllers; whole VIP room; packages; in ILS. Enter the same in ggLeap. | Phase 5 |
| Test phones | One iPhone on iOS 16.4 or later; one low-end Android | Phase 4 and Phase 6 |
| Decisions | Answers to the open questions in section 15 (Q1 to Q6); the defaults apply until then | Before Phase 2 |
| Privacy text | Read and approve the privacy page in both languages | Phase 4 |
| Print pack | Change "XP" to coins on the member card before it is printed | Before printing |
| Later | An Apple Developer account and a Google Wallet issuer account for the Wallet cards | After launch |

## 15. Risks and open questions

Nothing here blocks the build: every item has a default, and the build runs on it until the owner says otherwise.

### Questions for the owner

| # | Question | Default the build uses | The other option |
|---|---|---|---|
| Q1 | How does a customer see the map for another day or time? (D4) | The map follows the day and time chosen in the sheet, and offers "try another time" when a zone is full (5.2) | Add a small day-and-time control above the map on the canvas, so the time is chosen first |
| Q2 | Is sign-in required on the sign-up screen? (D3) | Yes. "or fill in your details" becomes "Now your details" after Google returns | Allow booking with name and phone only; this conflicts with the locked sign-in decision and leaves no way back into the account |
| Q3 | Where is "book the whole room"? (D5) | A text button in the sheet when the picked seats are in one free VIP room | A control on the map; needs a canvas change |
| Q4 | Do customers see prices? (D6) | No; payment text only, as on the canvas. The estimate is built and switched off | Switch the estimate line on once real prices are entered |
| Q5 | What does the free-cancellation window do without payments? (D9) | Customers can cancel until the start; late cancels and no-shows are counted for staff; no automatic pause | Block late cancels online, or switch on the pause after three strikes |
| Q6 | Are the thresholds, perks and gifts in 7.2 right, at 1 coin a minute? | Seeded as written; editable in the admin | The owners' own numbers |

### The unverified items from the brief

| Item | Default the build runs on | Fallback |
|---|---|---|
| Formats of `Machines`, `Duration`, `Start` | Whatever spike S1 shows works; the client and schemas are written after the fixtures | Match bookings on user, start and devices if `Metadata` does not come back |
| Rate limits | Basic plan, 20 a minute and 10,000 a day; the design uses about half | Slow live polling to 60 s; move to the Pro plan ($50 a month) if the health screen shows more than 8,500 a day for a week |
| Lifetime coins | The polling ledger; it can miss at most about 5 coins per redemption and never over-counts | An exact figure from ggLeap if S3 finds one |
| Console availability | Computed by us from bookings, live console state and `console_sessions` | None needed; staff must start and stop PS5 sessions from our admin so the end times are known |
| Controller pricing and two price lists | Owners edit prices in our admin; ggLeap does the billing; a nightly check flags any difference; the customer estimate stays off until they match | Staff add an "Extra controller" product at the POS |
| Polling every 30 s | pg_cron and pg_net calling one Next.js route | 60 s polling, or the same tick function behind a Supabase Edge Function if Vercel is the problem |
| Moving level groups | `apply-free-group` from the outbox | `users/update`, or a to-do list for staff |
| Double bookings | The Postgres exclusion constraint first; ggLeap's own refusal second; 60-second reconciliation third | A conflict list that staff resolve; nothing is cancelled automatically |

### Other risks

| Risk | Why it matters | Default |
|---|---|---|
| Links opened inside Instagram or Facebook | Most customers will arrive from social links; Google sign-in and install do not work in those embedded browsers | Detect them and ask the customer to open the page in the browser before sign-in |
| WhatsApp approval | Business verification and template approval can take days to weeks; the API number cannot also be used in the WhatsApp app | Start now with a dedicated number; ship Phase 2 with WhatsApp off if needed, using push and the booking page |
| +970 and +972 | A customer's WhatsApp may be registered under either code | Try +970, then +972, and remember what worked |
| Two admin panels | Staff could do the same job in the wrong place | One rule in the runbook: bookings, blocks, PS5 start and stop, and top-ups in our admin; everything else in ggLeap |
| A friend with a counter-made ggLeap account later books online | Their username is "taken" by themselves | Staff link the existing account on the Customers screen; the sign-up error says so |
| iPhone push needs the home-screen step | Many iPhone users will not install | WhatsApp carries the two booking messages; push is an extra |
| Daylight-saving dates | Palestine's dates change by decision and server data can lag | The offset override and the time check on the health screen |
| ggLeap or the venue's internet is down | Bookings cannot be confirmed | Bookings wait up to about 8 minutes, then fail with a clear message; the map shows its age; the counter keeps working in ggLeap |
| One job runner | If the Vercel deployment is down, polling stops | Health alert; Instant Rollback; the tick is one function and can be moved |
| No payment, so no cost to hoarding | Seats could be booked and left empty | 15-minute release, two active bookings per customer, ten seats per booking, strikes visible to staff |
| Amber on level progress (D7) | The brand book lights XP in amber; the brief does not allow it | White progress, amber glow on the current level; one token to change if the owners prefer amber |
| "XP" in the brand book and print pack (D1) | Customers would see two words for one thing | The app says coins; fix the printed card before printing |
| Facebook approval | Timing is Meta's | Built behind a switch; launch with Google |
| Station numbers | The map must match the signs | `stations.label` is editable; confirm with photos before Phase 1 ends |
| The owner maintains the code | Changes after launch must stay safe | Small files, typed boundaries, tests in CI, `CLAUDE.md`, the runbook |

### Notes on locked decisions

These stay as decided; the plan is built on them.

- **Phone numbers are never verified.** A mistyped or borrowed number sends WhatsApp messages to a stranger and weakens no-show accountability. Default: the customer page shows "unverified" until staff tap "Verified at the counter" on the first visit. If it becomes a problem, add a WhatsApp one-time code at sign-up; it costs one message per customer.
- **Google and Facebook only.** iPhone users who are not signed in to Google in Safari face an extra step. Default: keep it. Watch the sign-up completion rate on iPhones for the first month.
- **"Follow Version 2 exactly."** Q1 and Q3 each add one text control that Version 2 does not draw. Default: add both to the canvas's "Current design" page for the owner's approval before Phase 2; Version 2 itself stays frozen.

## Sources

Opened for this plan:

- [ggLeap help: API token, rate-limit plans and usage dashboard](https://helpdesk.ggcircuit.com/en/article/1swcxos/)
- [Supabase: Cron quickstart, sub-minute schedules and pg_net](https://supabase.com/docs/guides/cron/quickstart)
- [Vercel: usage and pricing for cron jobs](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)
- [Meta: pricing on the WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)

From search results, to confirm before relying on the numbers:

- [Third-party table of Meta's 1 October 2026 rate card (the "Other" market rate)](https://usewhapi.com/whatsapp-api-pricing/)
- [ggLeap help: coin configuration](https://help.ggcircuit.com/knowledge/coin-configuration-setting)
- [ggLeap help: user groups](https://helpdesk.ggcircuit.com/en/article/6n0c9w/)
- [OneSignal: web push on iPhone and iPad](https://documentation.onesignal.com/docs/web-push-for-ios)

Supabase and Vercel plan prices are as reported in November 2026; check both pricing pages when the accounts are opened.
