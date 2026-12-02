# Camera auto-score test

End-to-end check of `camera.js` with a synthetic camera feed: a dartboard filmed at an angle, 7 darts landing at known spots, darts pulled once with someone in front of the board and once without.

```
cd tests/camera
python3 make_video.py a      # angled view          -> board.y4m,   cal_a.json
python3 make_video.py b      # other angle, sideways -> board_b.y4m, cal_b.json
cd ../.. && python3 -m http.server 8765 &
node tests/camera/run.js a   # needs Playwright + Chromium
node tests/camera/run.js b
```

Expected log for both: T20, 19, D18 (Team 1), darts pulled, Bull (50), 5 (miss), T17 (Team 2), darts pulled, 20 (Team 1).
The generated `.y4m` videos are large (~150 MB) and are git-ignored.
