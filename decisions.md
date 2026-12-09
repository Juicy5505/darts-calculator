# Decisions

Newest first. Each entry: date (MM/DD/YYYY), the decision, and why.

## 12/09/2026: Design tokens in `styles.css`
- **Decision:** All colours, type sizes, spacing, radius, shadows and motion durations are tokens in `:root` in `styles.css`. `app.js` and `camera.js` read team and overlay colours from those tokens instead of hard-coding them.
- **Why:** The design-system audit found 23 hard-coded colours, 13 one-off font sizes and 10 different gaps. One home per value keeps the app consistent and makes future restyling a one-line change.

## 12/09/2026: Accessibility baseline
- **Decision:** Primary buttons use `--color-primary-strong` (#d63a2f, 4.7:1 with white). Buttons are at least 44px tall. Keyboard focus shows a 3px amber ring. Borders were raised to 2.4:1 contrast. Rows that can no longer score are dimmed and struck through, while disabled keys are greyed out.
- **Why:** The audit measured 3.9:1 on primary buttons, 37px small buttons and 1.6:1 borders. Score keys on the shortest phones (iPhone SE) stay under 44px tall so the game still fits on one screen; they are 90px wide.

## 12/02/2026: Team colours belong to the team
- **Decision:** Each team keeps its colour (red, blue, amber, purple) through rematches.
- **Why:** Colours that followed throwing order swapped on every rematch, which was confusing.

## 12/02/2026: Camera auto-scoring runs on the phone
- **Decision:** Single-camera detection runs entirely in the browser. It uses 4-point calibration (any angle) and frame differencing, and always offers Undo and tap-to-log as fallbacks.
- **Why:** There's no server to run and no video leaves the phone. Single-camera tip detection is approximate, so manual correction is always available.

## 12/02/2026: Hosting on Vercel, installable web app on iPhone
- **Decision:** The web app is hosted on Vercel and installed on the iPhone via Add to Home Screen. The SwiftUI app in `ios/` is kept for a future TestFlight build.
- **Why:** Apple only allows native installs through Xcode, TestFlight or the App Store. The home-screen app works now, offline, with no Apple developer account.

## 12/02/2026: Standalone app with no build step
- **Decision:** Replaced the old Vue 2 multi-game app with plain HTML, CSS and JavaScript, with no dependencies.
- **Why:** The old toolchain was outdated, and a no-build app deploys anywhere and is easy to change.
