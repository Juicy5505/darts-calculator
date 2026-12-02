# Cricket Darts

A simple scorekeeper for darts Cricket. Enter team names and tap buttons to log each dart. A Watch screen shows where every team stands on a large board you can read from anywhere in the room.

No install or build step. It's plain HTML, CSS, and JavaScript.

## Run it

- **Locally:** open `index.html` in any browser.
- **Hosted:** serve the repo root as a static site (GitHub Pages, Netlify, etc.).

## How to play

1. Enter 2–4 team names. **Play with points** is off by default: the first team to close 15–20 and Bull wins.
2. On each throw, tap **S / D / T** on the number hit (Bull is **25 / 50**), or tap **Miss**.
3. After 3 darts the turn passes to the next team automatically. **Next team** ends a turn early, and **Undo** reverses any tap.

Marks: `/` = 1, `X` = 2, circled `X` = closed. A row fades once every team has closed it.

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
