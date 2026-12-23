# The approved design

The owner approved this design and wants the app to look **exactly** like it. It is not a starting point or a mood board.

- `screens/`: a picture of every screen and state, taken from the canvas ("Version 3") on 23 Dec 2026. **Look at these first.**
- `map/`: both floors, large, with nothing chosen.
- `Main-phone.dc.html`, `Desktop.dc.html`, `Map.dc.html`: the source. Take exact sizes, colours, positions, timings and Arabic wording from here. They need a viewer that is not in the project, so read them; they don't open in a browser.
- `previous/Map.dc.html`: Version 2 of the map. Only a test still reads it. **Never build from it.** T-015 deletes the folder.
- `tokens.json`: the design tokens. Where the source uses a value the tokens lack, the source wins.
- `logo/`: `glitch-mark.svg` (phone, 36 × 36 px, and the confirmation screen), `glitch-wordmark-en.svg` and `glitch-wordmark-ar.svg` (desktop, 28 px high).

## Version 3: what changed from Version 2

Approved by the developer on 23 Dec 2026. Everything not listed here is as before.

**The map** (all numbers are in `Map.dc.html`)
- Both plates are 680 high (were 600), the world 756 × 708. The seats keep their size.
- Ground floor: no bar, stools, lounge or entrance. Six café tables with four chairs each, and a café TV on the left wall, in the middle of the tables. The TV is furniture: never a button.
- The PS5 room is taller with wider gaps; P1 and P2 line up with P3 and P4. A corridor lies in front of the PC rooms, which moved down by 80.
- New zone **Racing** with one seat, **R1**, on the right wall: seat, steering wheel, TV. The player faces right.
- VIP PS5 rooms: the TV is on the left wall, one couch runs along the other three walls, and a bean bag lies in the middle on a rug. The door is in the bottom left corner. Couch, bean bag and light belong to one station (P6, P7) and change colour together. The "Playing" or "Booked" tag sits in the middle of the room.
- Phone: a lit zone that would reach under the floor and day buttons is drawn smaller and stays above them. Version 2 covered seats 07 and 14.

**The booking screens**
- A third device button: "سباق" / "Racing". While it is on, Regular and VIP are greyed out and can't be pressed.
- Pressing R1 on the desktop map turns the Racing filter on by itself.
- Racing starts every 30 minutes and is booked in steps of 30, shortest 30, longest 3 hours. ₪10 per 30 minutes for the seat, not per person. "One player at a time." stands where the PS5 has its controllers.
- The desktop map is 680 × 540 (was 680 × 500).
- Arabic summary under the map: seat, dot, price, in that order from the right ("P7 · 15 ₪ بالساعة"). Version 2 mixed them up.

## What the pictures show

Phone pictures are 390 × 844 at 2x, desktop pictures 1440 × 900 at 2x. Scrollbars are hidden.

| Picture | How to get there |
|---|---|
| `phone-*-01` to `03` | Booking page as it opens; Floor 0 pressed; Floor 1 pressed |
| `phone-*-04`, `05` | Day list open; Sunday 22 chosen |
| `phone-*-06` to `13` | Each zone lit, then with picks: PC regular (01, 02), PC VIP (20, 21, 22), PS5 regular (P1), PS5 VIP (P7) |
| `phone-*-14` to `16` | Booking sheet with 20, 21, 22; the same scrolled down; the PS5 sheet with controllers, scrolled down |
| `phone-*-17` to `19` | Your details; scrolled down; after pressing confirm with empty fields |
| `phone-*-20` | Booked |
| `phone-*-21`, `22` | Racing lit; R1 picked |
| `phone-*-23`, `24` | Booking sheet for R1, 30 minutes; the same with 1½ hours, scrolled down |
| `phone-*-25` | Racing booked |
| `desktop-*-01` to `04` | PC VIP, PC regular, PS5 regular and PS5 VIP, each with picks |
| `desktop-*-05` to `07` | PS5 VIP with nothing picked; day list open; Sunday 22 chosen |
| `desktop-*-08`, `09` | Racing with R1 picked; Racing with nothing picked |

Data in the pictures, for Thursday 19 November, 20:00, 2 hours:

- Booked: 03, 04, 09, 17, 18, 27, P2. Playing now: 11, 12, 26, 30, P4, P6 (free at 21:00). Everything else is free.
- Times 18:00 and 19:00 are full; for racing 18:30 and 19:00. On another day the source sets other bookings: see `booked` in `Map.dc.html`.
- Prices per person per hour: PC 8, PC VIP 12, PS5 10, PS5 VIP 15 ₪. Racing: 10 ₪ per 30 minutes.

## How to match it

1. Build the screen from the source, not from memory or from a skill's taste. Don't improve, simplify or modernise it.
2. Load the data above in the fake, open the same state at the same size and 2x, and take a screenshot with the same file name.
3. Put the two side by side and compare: layout, spacing, type, colours, glow and beams, cut corners, icons, wording, and right-to-left order. Positions and sizes should be within 2 px.
4. List every difference, fix it, and take the picture again.
5. Compare movement with the source too: the same property, duration and curve.

The pull request shows design and app side by side for every state it touches, in both languages, and lists what still differs.

## When a difference is allowed

Only for these reasons, and always listed in the pull request:

- `docs/OWNER-DECISIONS.md` says so.
- `docs/ACCESSIBILITY.md` needs it. Choose the smallest visible change.
- Real data or a screen size the pictures don't show. Keep the same style.

Anything else: ask the developer before merging, with both pictures. A screen that has no picture here (admin, account, rewards) follows the same style, and the developer sees it before it is merged.

## To put right in Phase 1

- **The booking page is the home page.** The page with the wall of stations on `/ar` and `/en` is a stand-in and was never part of the design. Replace it.
- **The header** uses the logos from `logo/` instead of the word GLITCH in type.
- **Text sizes** that T-003 merged with a near twin go back to the exact sizes in the source.
- **Arabic seat chips on desktop** use the font the desktop source gives them.
