# GLITCH · Accessibility (WCAG 2.1 AA) — acceptance criteria

## Already in the design
- **Contrast:** every text and control pair passes. Lowest text pair: grey station numbers on the hatched stripes, 5.35:1. Control edges 3.57:1. Amber focus ring on night 9.87:1.
- **Keyboard:** filters, zones and stations reachable with Tab, visible amber focus ring. Enter and Space select. The booking sheet focuses its first button when it opens; Escape closes it.
- **Not color alone:** booked = hatched, playing = filled grey with the monitor on, selected = amber and listed in the bottom bar.
- **Screen readers:** each station is announced as "Station 07, VIP 1, free" (or Arabic). Non-bookable areas are named but not drawn as text. The selection count is aria-live. Page language follows the EN / عربي switch.
- **Touch targets:** 44 × 44 px minimum. Stations have an invisible 4 px hit area. Filters are 44 px tall.
- **Forms:** every input has a visible label. Errors under the field with a plain fix ("Enter a valid mobile number, e.g. 0599123456"), linked to the field and announced, cleared as soon as you type.
- **Motion:** glow, glitch bars, map zoom and sheet respect "reduce motion".

## Must be handled in the real build
1. **Text size up to 200%:** rem units and flexible heights. Bottom bar, sheet and header grow, never cut text.
2. **Small phones (320 px wide):** filters wrap, the map area shrinks, the bottom bar button moves under the summary.
3. **Focus trap in the booking sheet:** Tab stays inside while open; focus returns to "Continue" on close.
4. **Booked and playing stations:** findable by screen readers (aria-disabled, not hidden), skipped by Tab.
5. **Pinch-zoom** must not block the browser's own zoom (no `user-scalable=no`).
6. **Test with VoiceOver and TalkBack** in Arabic and English before launch.
