# GLITCH · Floor plans (text description for the seat map)

Taken from the architect's drawings and the client's marked-up sketches (2026-11-13 and 2026-11-16).
Orientation below is as the plan is drawn: "top" = the side with the café and the PS5 area. Changed on 2026-12-23 (Version 3 of the design); the numbers are in `design/Map.dc.html`.

## Ground floor

| Area (position on the plan) | What it is | Bookable | Stations |
|---|---|---|---|
| Left, whole upper half | **Café:** six tables with four chairs each, and a TV on the left wall in the middle of the tables | No | — |
| Top right | **PS5 area:** two sofas in a left column with their TVs on the left wall (P1, P2), three sofas in a right column with their TVs on the right wall (P3, P4, P5) | Yes | **5 PS5 consoles** |
| Right, under the PS5 area | **Racing:** one seat with a steering wheel, facing its TV on the right wall. Runs on a PS4, one player | Yes | **1 (R1)** |
| Middle | Corridor in front of the PC rooms | No | — |
| Bottom left | **VIP PC room 1:** closed room, one long central table with PCs on both sides | Yes | **10 PCs** (5 per side) |
| Bottom middle | **Standard PC corridor:** two rows facing the side walls | Yes | **14 PCs** (7 per side) |
| Bottom right | **VIP PC room 2:** same as VIP room 1 | Yes | **10 PCs** (5 per side) |

## Upper floor

| Area | What it is | Bookable | Stations |
|---|---|---|---|
| Room A (top) | **VIP PS5 room**, about 3.75 × 4.30 m | Yes | **1 PS5** |
| Room B (below room A) | **VIP PS5 room**, about 3.65 × 4.35 m | Yes | **1 PS5** |
| Corridor along the left side (about 1.20–1.30 m wide), with a door into each room | Circulation | No | — |

The two rooms are **stacked on top of each other**, sharing one wall. The rest of the upper floor is outside GLITCH's area and isn't shown.

## Totals
- **34 PCs:** 14 standard (01–14) + 20 VIP (15–24 in VIP 1, 25–34 in VIP 2)
- **7 PS5s:** P1–P5 on the ground floor + P6, P7 in the VIP rooms upstairs
- **1 racing seat:** R1 on the ground floor

## Map behavior
- **Drawn, not labelled:** non-bookable areas (café tables with their TV, the upstairs corridor with the brand's contour lines) are drawn from above in quiet grey, with no text. Their names stay available to screen readers. **Stairs, the entrance and door swing arcs are not drawn**; doors show only as gaps in the walls.
- **Stations are furniture from above:** PCs are a desk, a monitor and a gaming chair (the chair carries the number); PS5s are a TV on the wall and a sofa. VIP chairs and sofas carry the brand's 45° cut corner. States: free outline, booked hatch, playing grey, yours amber.
- **Upper floor:** a tall plate the same height as the ground floor, corridor on the left (brand contour lines), the two VIP PS5 rooms stacked on the right, each with its door from the corridor. Each room: a TV on the left wall, one couch along the top, right and bottom walls, and a bean bag in the middle on a rug. The door is in the bottom left corner.
  - **Occupied rooms are labelled in the middle of the room:** "Playing · free at 21:00" (grey tag with a slowly pulsing dot) or "Booked 20:00–22:00" (dashed tag with a hatch mark). Screen readers read the same text. Times come from ggLeap.
- **Light from the screen:** the beam from a screen to its seat shows **only on stations the customer has picked**, on every type of station. **Picked VIP PCs** get a stronger version: amber light across the desk to the chair, and the station glows softly.
- **VIP effect (when the VIP filter is on, for PC or PS5):**
  - **Room powers on:** screens switch on in amber one after another (flicker ripple, about 55 ms apart). In the VIP PS5 rooms **both TVs light up**, whatever their state. In the VIP PC rooms, the monitors of free and picked PCs light up.
  - **Spotlight:** everything outside the VIP rooms dims to about 18% (35% for regular filters), and amber corner brackets frame each VIP room, with the 45° cut on the bottom-left bracket. The glitch bars used for regular zones are replaced by the brackets.
  - Both respect "reduce motion".
- **Phone, no scrolling:** the whole center shows first (both floors side by side, fitted). A filter or a zone tap zooms smoothly into the matching zones; the rest stays faintly visible. Tapping an active filter again clears it.
  - **Floor buttons** at the bottom start corner of the map: "Whole center" (المركز كلّه, default), "Floor 0" (الأرضي), "Floor 1" (الأول). When a filter is zooming the map, none is highlighted, and "Whole center" zooms back out.
  - **Date button** at the bottom end corner (see OWNER-DECISIONS Q1).
- **Desktop:** both floors fit on one screen with no scrolling; filters and zone clicks only change what glows. The map key sits in one row under the map. No floor buttons on desktop. The date button sits after the filters.
