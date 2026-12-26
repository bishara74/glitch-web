# ggLeap Public API: what GLITCH can use

Source: ggCircuit BE API v1.0.0, the official spec (`swagger-public.yaml`) linked from https://admin.ggleap.com/public-api-documentation. 93 operations, read 2026-11-15.
Base URLs: `https://api.ggleap.com/production` and `https://api.ggleap.com/beta`.

## Authentication and limits
- `POST /authorization/public-api/auth` with the center's AuthToken (from the web admin's API page) returns a JWT.
- Every request sends the JWT in the `Authorization` header. The JWT is valid for 10 minutes; renew it every 5.
- Rate limits: Basic plan 20 requests/minute, 10,000/day, reset at midnight UTC.
- **No webhooks**: our server polls ggLeap and caches in Supabase. The browser never calls ggLeap; the token lives only on the server.

## Capabilities

| Area | Endpoints | What GLITCH does with it |
|---|---|---|
| **Bookings** | `GET /bookings/get-bookings`, `get-booking`, `get-unfinished-bookings`; `POST /bookings/create`, `update`, `finish`, `delete`; `POST /bookings/get-available-machines`; `POST /bookings/reassign-booked-machine` | Create, update and cancel bookings in ggLeap. Create body accepts `Machines`, `ConsoleUuids`, `UserUuid`, `Start`/`StartLocal`, `Duration`, `ShouldLockPc`, `Otp`, `GuestName`, `BookerEmail`, `BookerPhone`, `Metadata`, and others. |
| **PCs** | `GET /machines/get-all`; `POST /machines/set-screen-lock`; `POST /machines/execute-action` | Live PC status on the map; admin actions (`UserLogin`, `UserLogout`, `Restart`, `Shutdown`, …). |
| **PS5 / consoles** | `GET /consoles/get-all`; `POST /consoles/user-action` (`Login` / `Logout` with `DeviceUuid`, `UserUuid`) | Staff start and stop PS5 sessions from our admin; ggLeap does timing and billing. |
| **Customers** | `POST /users/create`, `update`, `upsert`, `undelete`, `reset-password`; `DELETE /users/delete` (a soft delete); `GET /users/user-details`, `check-username`, `check-email`, `summaries` | Signing up on the website creates the ggLeap account. Seen at the real ggLeap: `user-details` answers **400, not 404**, for an unknown `Username`. |
| **Balance and time** | `POST /users/add-balance`; `POST /users/add-play-time`; `GET /sessions/get-user-sessions`, `/sessions/get-time` | Counter top-ups recorded from our admin. |
| **Game passes and products** | `/users/gamepasses/*`; `/pos/gamepasses/*`; `/pos/products/*`; `POST /pos/sales/create` | Packages and counter sales. |
| **Transactions** | `GET /transactions/history`, `search`; `POST /transactions/refund`; `/activity-logs/*` | Spending history for the account page. |
| **Customer groups** | `GET /user-groups/list`, `list_v2`; `POST /user-groups/create`, `update`, `apply-free-group` | Levels (Rookie → Legend) as ggLeap groups with discounts. |
| **Coins** | `GET /coins/balance`, `/coins/all-balances`, `/leaderboards/coins` | **Read-only.** No endpoint to add coins. |
| **Layouts** | `GET /layouts/list-rooms`, `/layouts/list` | Room names only; our SVG map stays custom. |

## Consequences
1. **ggLeap is the single source of truth** for PCs, consoles, sessions, balance, bookings, groups and coins.
2. **Our app owns** the seat map, levels and notifications, plus a cached copy of ggLeap data.
3. **Coins only (no XP)** — see OWNER-DECISIONS.md.
4. **Levels = ggLeap customer groups.**
5. **Polling:** machines and consoles every ~30 s; bookings, sessions and transactions less often, within the limits.

## PS5 bookings
- `POST /bookings/create` accepts `ConsoleUuids`.
- `GET /consoles/get-all` returns `Uuid`, `Name`, `Type`, `GroupUuid`, `Deleted`, `Users`, `Guests`.
- `get-available-machines` returns **PCs only**; console availability is computed from `get-bookings` plus live console state.
- No concept of controllers: the count goes in `Metadata` (e.g. `{"controllers": "2"}`).

## Still to verify with the live account (spikes S1–S11)
- Exact field formats for `Booking.Machines`, `Duration` and `Start`.
- Whether `apply-free-group` assigns a level group.
- Rate limits on GLITCH's tier.
- Whether console minutes earn coins.
