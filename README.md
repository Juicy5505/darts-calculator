# Cricket Darts

A simple scorekeeper for darts Cricket. Enter team names and tap buttons to log each dart. A Watch screen shows where every team stands on a large board you can read from anywhere in the room.

No install or build step. It's plain HTML, CSS, and JavaScript.

**Live app:** https://cricket-darts-wheat.vercel.app (open it on your phone and add it to your home screen).

## Run it

- **Locally:** open `index.html` in any browser.
- **Hosted:** serve the repo root as a static site (GitHub Pages, Netlify, etc.).

## Install on your phone

The app installs to your home screen, opens full screen, and works offline. Installing requires the hosted (https) version, not a local file.

1. Turn on GitHub Pages: repo **Settings → Pages → Build and deployment → Source: Deploy from a branch**, then select the branch and `/ (root)` and click **Save**. After a minute the site is live at `https://<your-github-username>.github.io/darts-calculator/`.
2. Open that link on your phone:
   - **iPhone (Safari):** tap **Share → Add to Home Screen**.
   - **Android (Chrome):** tap **Install app** on the setup screen, or use the **⋮** menu → **Install app** / **Add to Home screen**.

## How to play

1. Enter 2–4 team names. **Play with points** is off by default: the first team to close 15–20 and Bull wins.
2. On each throw, tap **S / D / T** on the number hit (Bull is **25 / 50**), or tap **Miss**.
3. After 3 darts the turn passes to the next team automatically. **Next team** ends a turn early, and **Undo** reverses any tap.

Marks: `/` = 1, `X` = 2, circled `X` = closed. A row fades once every team has closed it.

## Camera auto-scoring

Tap **📷 Camera** on the game screen and point your phone at the board (prop it up anywhere it can see the whole board; any angle works).

1. **Calibrate once:** tap the outside edge of the double ring at the top of the **20**, then at the **6** (right), **3** (bottom), and **11** (left). Green rings appear over the board; drag the red dots until they line up, then tap **Done**. The calibration is saved, so you only redo it if the phone moves (**Recalibrate**).
2. **Throw.** Each new dart is detected when the board settles (about half a second), its tip is located, and the hit is logged for the current team (15–20 and Bull score; anything else counts as a miss). A pop-up shows what was logged with an **Undo** button.
3. **Pull your darts.** The app notices the board is empty again and, if the team threw fewer than 3 darts, moves to the next team.
4. **Fix anything by hand:** tap a dart on the screen to log it at that spot, or use Undo / Miss / Next team at the bottom.

Tips: steady phone (a stand or leaning against something), even lighting, and a view where darts don't hide each other. Darts that miss the board can't be seen; tap **Miss** for those. Camera access needs the hosted (https) app; everything is processed on the phone and nothing is uploaded.

## Watch screen

Tap **Watch** for a full-screen, marks-only board sized to fit the screen.

- **Rotate:** turns the board 90° at a time, so it reads correctly however the device is propped up.
- **Two-sided:** shows the board twice, one copy upside down, so people on both sides of a table can read it.
- **Fullscreen:** hides the browser bars. The screen stays awake while Watch is open (on supported browsers).
- The controls fade out after a few seconds. Tap to bring them back.

Open the app in a second tab or window on the same device (for example, `index.html#watch` on a monitor) and it updates live as scores are entered. The game is saved in the browser, so a refresh won't lose it.

## Files

- `index.html`: page layout
- `styles.css`: styling
- `app.js`: game logic, rendering, Watch view
- `camera.js`: camera auto-scoring (calibration, dart detection, tip location)
- Design tokens (colours, type, spacing, radius, motion) live in `:root` at the top of `styles.css`; use them instead of raw values
- `decisions.md`: why things are the way they are (newest first)
- `tests/camera/`: end-to-end test with a synthetic camera video
- `manifest.webmanifest`, `sw.js`, `icons/`: home-screen install and offline support
- `ios/CricketDarts/`: native iPhone app (SwiftUI), described below

## Native iPhone app (SwiftUI)

`ios/CricketDarts` is a SwiftUI version with the same rules and screens: Setup, Game (with unlimited undo), and a full-screen Watch board with Rotate and Two-sided modes that keeps the screen awake. Games are saved on the phone, so closing the app doesn't lose them.

To put it on your iPhone (needs a Mac with Xcode 16 or later; a free Apple ID works for your own phone):

1. Open `ios/CricketDarts/CricketDarts.xcodeproj` in Xcode.
2. Select the **CricketDarts** target → **Signing & Capabilities** → choose your Apple ID under **Team**. If Xcode says the bundle identifier is taken, change `com.juicy5505.CricketDarts` to something unique.
3. On the iPhone, turn on **Settings → Privacy & Security → Developer Mode**, restart when asked, and confirm the prompt after it restarts. (The setting appears after you first connect the phone to Xcode.)
4. Plug in your iPhone, pick it as the run destination, and press **Run**. The first time, on the phone go to **Settings → General → VPN & Device Management** and trust your developer certificate.

With a free Apple ID, apps installed this way stop opening after 7 days; press Run again to reinstall. A paid Apple Developer account removes that limit and allows TestFlight/App Store distribution.

Requires iOS 17 or later.
