# GLITCH · Owner decisions — these override docs/BUILD-PLAN.md

Recorded 19 Nov 2026. Where BUILD-PLAN.md (written by Fable from the brief) disagrees with this file, **this file wins**. For anything visual, **`docs/design/` wins (Version 3, 23 Dec 2026)**, a copy of "Current design" on the canvas: https://claude.ai/artifact/SbyH2MAgZafBhrgn7VvTqY. Where the plan says `MapV2`, `MainV2` or `DesktopV2`, read `docs/design/`.

| # | Decision | What changes in the plan |
|---|---|---|
| Q1 | **A small date button, today by default — kept out of the way but clear.** Phone: a button at the bottom corner of the map, opposite the floor buttons, showing a calendar icon, "اليوم" / "Today" and a chevron. Tapping it opens a short list of seven days (today + 6) above it; each row shows the day ("اليوم", "بكرا", "السبت"…) and the date ("21 تشرين الثاني"). When a day other than today is chosen the button turns white and reads e.g. "الأحد 22", so it is obvious the map is not showing today. Desktop: the same button sits after the PC/PS5 and Regular/VIP filters, with the list opening below. Picking a day redraws the map for that day and clears the selection. Escape closes the list. | `booking_horizon_days` default **7** (not 4). The map's reference window starts from the chosen day (section 5.2). The **Day** section is removed from the booking sheet / desktop panel; the sheet shows the chosen date as one line with "غيّر اليوم" / "Change day" (back to the map). |
| Q2 | **Name and phone are required; signing in is separate and optional.** | Booking does **not** require an account login. The first-booking screen asks for name, mobile, WhatsApp consent, and the ggLeap username + PC password (still required for the booker). A "سجّل دخول (اختياري)" / "Sign in (optional)" block sits at the bottom. Plan section 6.3 C3 (sign-in required) and D3 are replaced. Without sign-in, the customer reaches their booking through the WhatsApp link (`/b/[code]`); when they sign in later, bookings are matched on the phone number. |
| Sign-in | **Main method: phone number + one-time code on WhatsApp. Second method: Google.** Facebook is dropped for now. | Supabase Auth phone sign-in with the **Twilio Verify** provider, channel `whatsapp` (Supabase supports WhatsApp only through Twilio / Twilio Verify). Buttons: "كود على واتساب" / "WhatsApp code" and "Google". A successful code also marks the phone as verified (`profiles.phone_verified_at`). Remove the Facebook tasks (T-064) and the Meta app review from the owner checklist; add a **Twilio account with a WhatsApp sender and a Verify service** (Phase 2). SMS fallback only if WhatsApp delivery proves unreliable. Rate-limit code requests (Supabase's OTP limits plus ours: 3 per number per 10 minutes). |
| Q3 | **No "Book the whole room" button.** | Drop section 5.5's text button and D5. Customers who want a whole VIP room pick all ten seats by hand (still treated as a whole-room booking when all ten are picked). |
| Q4 | **Show prices.** Sample prices for now; the owners set real ones in the admin later. **No "about/estimate" wording.** | Show the **per-hour price per person** next to the zone (bottom bar after picking, booking sheet zone line, desktop panel): "12 ₪ بالساعة" / "₪12 an hour". At checkout show the **per-person price for the whole booking**: "24 ₪ عالواحد" / "₪24 per person", with the line "12 ₪ بالساعة × ساعتين". The confirmation screen says "بتدفع 24 ₪ عالواحد عند الكاونتر لما توصل." `show_price_estimate` defaults **on** and the wording is "price", not "estimate". Sample rates: PC regular 8, PC VIP 12, PS5 regular 10, VIP PS5 15 ₪ per person per hour (for PS5, per controller). |
| Q5 | **No free-cancellation window. Customers can cancel online until 45 minutes before the start.** | Remove `free_cancel_minutes` and the "late cancel" idea. Add `cancel_cutoff_minutes` = **45** (editable). Inside 45 minutes the Cancel button is disabled with "ما بتقدر تلغي أونلاين بآخر 45 دقيقة. احكي معنا على الكاونتر." No-shows are still counted for staff. The sheet, the confirmation screen and the WhatsApp texts mention the 45-minute rule. |
| Q6 | Level thresholds and rewards: **not decided yet.** Keep the plan's defaults as editable seed values. | — |
| Racing seat (23 Dec) | **One steering wheel seat, R1, on the ground floor.** "Steering wheel (racing)" / "سباق". It runs on a PS4, one player at a time, **10 ₪ per 30 minutes**. | 42 stations, 7 zones. Third device type. Fixed names: `device_kind` value `race`; zone `racing` (tier `regular`, floor 0, `سباق` / `Steering wheel (racing)`; on the map `سباق` / `Racing`); station `race-1`, label `R1`; `d=race` in the address. Racing has its own rules: starts and lengths in steps of 30 minutes, shortest 30, longest 180 (180 is our sample, editable). The price is for the seat and never multiplied by people. Booked online like the rest: **assumed, the developer has not confirmed it yet.** How ggLeap handles a PS4 is not tested: link it as a console and check it with the spikes. |
| Floors (23 Dec) | **New floor plans:** café with six tables instead of bar and lounge, VIP PS5 rooms with the TV on the left, couches on three walls and a bean bag. No entrance on the map. | `docs/design/README.md`, "Version 3", and `docs/FLOOR-PLANS.md`. |
| PS5 coins | **Decide later**, when the build reaches levels (Phase 4). Keep the S3 console test in Phase 0 so the answer is ready. | — |

## Facts found while planning
- **ggLeap API limits:** the included Basic plan allows 20 requests a minute and 10,000 a day (Pro: 50 and 30,000 for $50 a month). The polling design uses about 5,300 a day. Source: https://helpdesk.ggcircuit.com/en/article/1swcxos/
- **The 30-second clock:** Supabase pg_cron (`'30 seconds'`) + pg_net posting to `/api/jobs/tick` in the Next.js app. No Edge Functions, no Vercel Cron.
- **Double bookings:** a Postgres exclusion constraint on `station_occupancy (station_id, during)` is the lock.
- **WhatsApp cost:** +970 numbers bill at Meta's "Other" market rate, about $0.0077 per delivered utility message (rate card of 1 Oct 2026).
- **Lifetime coins:** counted by our own ledger from `/coins/all-balances` every 5 minutes, unless spike S3 finds an exact figure in ggLeap.
- **WhatsApp sign-in codes:** Supabase phone sign-in supports a WhatsApp channel only with the Twilio or Twilio Verify provider. Source: https://supabase.com/docs/guides/auth/phone-login

## Coins on PS5 (checked 19 Nov 2026)
- ggLeap's coin help article describes earning only by **minutes logged in on a PC**, with multipliers by GamePass, user group and PC group. No console multiplier. Source: https://helpdesk.ggcircuit.com/en/article/1vxn3rl/
- **Spike S3 also checks:** log `glitch_test` into the test console for 10 minutes and see whether the coin balance rises.

## Review notes on the plan
- The WhatsApp reminder text says "اليوم" / "today"; a booking at 00:00 or 01:00 gets its reminder the evening before. Use the day name instead.

## Account status (22 Dec 2026)
- ggLeap **trial account with 5 PCs** is live. The owner's developer has the Public API token and a test console in the admin.
- The spike scripts (T-008) run on the developer's computer, with the token in `.env.local`, never committed. The trial has 5 PCs, so tests use one of those and the test console instead of PC 34 and P5; map the remaining stations when the center's PCs are installed.
- Still open with ggLeap: how long the trial lasts, and whether this account becomes the paid one (device IDs change if not).

## Superseded in older docs
- `GGLEAP-API.md` points 2 and 4 (XP computed by our app): replaced by coins only.
- `FEATURES.md` sign-in with Google and Facebook: replaced by optional sign-in with a WhatsApp code or Google (Facebook dropped for now).
