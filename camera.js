/* Camera auto-scoring: the phone camera watches the board, finds each new dart,
 * and logs it to the game. Works from any angle: a 4-point calibration gives a
 * perspective transform (homography) between the camera image and the board.
 * No dependencies. Talks to the game through window.CricketApp (see app.js). */
(() => {
  'use strict';

  const CAL_KEY = 'cricket.camera.calibration.v1';
  // Standard steel-tip board, in millimetres from the centre.
  const R = { innerBull: 6.35, outerBull: 15.9, trebleIn: 99, trebleOut: 107, doubleIn: 162, doubleOut: 170 };
  const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]; // clockwise from the top
  // Calibration targets: outside edge of the double ring at the middle of 20, 6, 3, 11
  // (board coordinates, x right / y down).
  const CAL_TARGETS = [
    { label: 'top of the 20', board: [0, -R.doubleOut] },
    { label: 'right side, at the 6', board: [R.doubleOut, 0] },
    { label: 'bottom, at the 3', board: [0, R.doubleOut] },
    { label: 'left side, at the 11', board: [-R.doubleOut, 0] },
  ];
  const PROC_W = 480;          // processing width (pixels)
  const TICK_MS = 120;         // analysis interval
  const DIFF_T = 28;           // per-channel colour change that counts as "changed"
  const WATCH_R = 225;         // mm: watch out to the number ring (dart bodies stick out past the double)

  const $ = (id) => document.getElementById(id);
  // Overlay colours come from the design tokens in styles.css.
  const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  // Plain rgba() so every canvas implementation accepts it.
  const withAlpha = (color, a) => {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
    return m ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${a})` : color;
  };

  // ---------------- maths ----------------
  /** Solve the 3x3 homography (h33 = 1) mapping 4 src points to 4 dst points. */
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -x * v, -y * v]); b.push(v);
    }
    // Gaussian elimination with partial pivoting.
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = c + 1; r < 8; r++) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const h = new Array(8);
    for (let r = 7; r >= 0; r--) {
      let s = b[r];
      for (let k = r + 1; k < 8; k++) s -= A[r][k] * h[k];
      h[r] = s / A[r][r];
    }
    return [...h, 1];
  }
  function apply(H, x, y) {
    const w = H[6] * x + H[7] * y + H[8];
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
  }

  /** Board position (mm) -> { target: 15..20 | 25 | null, multiplier, label }. */
  function scoreAt(x, y) {
    const r = Math.hypot(x, y);
    if (r <= R.innerBull) return { target: 25, multiplier: 2, label: 'Bull (50)' };
    if (r <= R.outerBull) return { target: 25, multiplier: 1, label: 'Bull (25)' };
    if (r > R.doubleOut) return { target: null, multiplier: 0, label: 'Off the board' };
    const angle = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
    const number = ORDER[Math.floor(((angle + 9) % 360) / 18)];
    let m = 1;
    if (r >= R.trebleIn && r <= R.trebleOut) m = 3;
    else if (r >= R.doubleIn) m = 2;
    const label = (m === 3 ? 'T' : m === 2 ? 'D' : '') + number;
    return { target: number >= 15 ? number : null, multiplier: m, label };
  }

  // ---------------- state ----------------
  let active = false;
  let stream = null;
  let timer = null;
  let mode = 'calibrate';      // 'calibrate' | 'adjust' | 'live'
  let calPoints = loadCal();   // normalized [x,y] video coords for the 4 targets, or null
  let draft = [];              // points tapped during calibration
  let Hn2b = null, Hb2n = null;
  let procCanvas, procCtx, PW = 0, PH = 0;
  let mask = null;             // indices of processing pixels inside the board
  let ref = null, prev = null; // reference (board without the new dart) and last frame
  let phase = 'learning';      // 'learning' | 'ready' | 'motion'
  let stableCount = 0, lastRefresh = 0;
  let markers = [];            // recent detections drawn on the overlay
  let boardRef = null;         // snapshot of the board with no darts in it
  let dartsOnBoard = 0;
  const debug = [];            // recent detections (tip in processing px), for testing
  let dragIdx = -1;
  let wakeLock = null;
  let toastTimer = null;

  function loadCal() {
    try { const v = JSON.parse(localStorage.getItem(CAL_KEY)); return Array.isArray(v) && v.length === 4 ? v : null; }
    catch (e) { return null; }
  }
  function saveCal() {
    try { localStorage.setItem(CAL_KEY, JSON.stringify(calPoints)); } catch (e) { /* ignore */ }
  }

  function setHomography() {
    Hn2b = Hb2n = null; mask = null; ref = prev = boardRef = null; dartsOnBoard = 0; phase = 'learning';
    if (!calPoints) return;
    const board = CAL_TARGETS.map((t) => t.board);
    Hn2b = homography(calPoints, board);
    Hb2n = homography(board, calPoints);
    buildMask();
  }

  // ---------------- camera ----------------
  async function start() {
    if (active) return;
    active = true;
    const video = $('cam-video');
    setStatus('Starting camera…');
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch (e) {
      active = false;
      setStatus('Camera blocked. Allow camera access for this site in Settings, then try again.');
      return;
    }
    if (!active) { stopTracks(); return; }
    video.srcObject = stream;
    await video.play().catch(() => {});
    await new Promise((res) => (video.videoWidth ? res() : video.addEventListener('loadedmetadata', res, { once: true })));
    procCanvas = document.createElement('canvas');
    PW = PROC_W; PH = Math.round(PROC_W * video.videoHeight / video.videoWidth);
    procCanvas.width = PW; procCanvas.height = PH;
    procCtx = procCanvas.getContext('2d', { willReadFrequently: true });
    draft = [];
    calPoints = loadCal();
    mode = calPoints ? 'live' : 'calibrate';
    setHomography();
    requestWakeLock();
    loop();
    render();
  }

  function stop() {
    active = false;
    clearTimeout(timer);
    stopTracks();
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }
  function stopTracks() {
    if (stream) for (const t of stream.getTracks()) t.stop();
    stream = null;
    const v = $('cam-video'); if (v) v.srcObject = null;
  }
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        const lock = await navigator.wakeLock.request('screen');
        if (!active || wakeLock) { lock.release().catch(() => {}); return; }
        wakeLock = lock;
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (e) { /* not allowed */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (active && document.visibilityState === 'visible') requestWakeLock();
  });

  // ---------------- image processing ----------------
  function buildMask() {
    if (!Hn2b || !PW) return;
    const idx = [];
    for (let y = 0; y < PH; y++) {
      for (let x = 0; x < PW; x++) {
        const [bx, by] = apply(Hn2b, (x + 0.5) / PW, (y + 0.5) / PH);
        if (Math.hypot(bx, by) <= WATCH_R) idx.push(y * PW + x);
      }
    }
    mask = Int32Array.from(idx);
  }

  function grab() {
    procCtx.drawImage($('cam-video'), 0, 0, PW, PH);
    const d = procCtx.getImageData(0, 0, PW, PH).data;
    const rgb = new Uint8Array(PW * PH * 3);
    for (let i = 0, j = 0, k = 0; i < PW * PH; i++, j += 4, k += 3) { rgb[k] = d[j]; rgb[k + 1] = d[j + 1]; rgb[k + 2] = d[j + 2]; }
    return rgb;
  }

  /** Colour change at pixel i (max channel difference), so a grey dart on a green/red bed still shows. */
  function delta(a, b, i) {
    const k = i * 3;
    return Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k + 1] - b[k + 1]), Math.abs(a[k + 2] - b[k + 2]));
  }

  function changedCount(a, b) {
    let n = 0;
    for (let k = 0; k < mask.length; k++) if (delta(a, b, mask[k]) > DIFF_T) n++;
    return n;
  }

  function loop() {
    if (!active) return;
    try { tick(); } catch (e) { /* keep running */ }
    timer = setTimeout(loop, TICK_MS);
  }

  function tick() {
    if (mode !== 'live' || !mask || !mask.length) { drawOverlay(); return; }
    const cur = grab();
    const area = mask.length;
    const minDart = Math.max(10, area * 0.0005);
    const maxDart = area * 0.08;
    const stableLimit = Math.max(6, area * 0.0008);
    const stable = prev ? changedCount(cur, prev) < stableLimit : false;
    prev = cur;
    stableCount = stable ? stableCount + 1 : 0;

    if (phase === 'learning') {
      setStatus('Hold steady… learning the board');
      if (stableCount >= 4) { ref = boardRef = cur; dartsOnBoard = 0; phase = 'ready'; lastRefresh = Date.now(); setStatus('Watching for darts'); }
    } else if (phase === 'ready') {
      const n = changedCount(cur, ref);
      if (n > minDart) { phase = 'motion'; stableCount = 0; setStatus('Dart detected… settling'); }
      else if (Date.now() - lastRefresh > 2000 && stable) { // follow slow lighting changes
        ref = cur; lastRefresh = Date.now();
        if (dartsOnBoard === 0) boardRef = cur;
      }
    } else if (phase === 'motion' && stableCount >= 3) {
      analyze(cur, minDart, maxDart);
      ref = cur; phase = 'ready'; lastRefresh = Date.now();
    }
    drawOverlay();
  }

  /** Compare the settled frame with the reference and score the new dart, if any. */
  function analyze(cur, minDart, maxDart) {
    const changed = new Uint8Array(PW * PH);
    let n = 0;
    for (let k = 0; k < mask.length; k++) {
      const i = mask[k];
      if (delta(cur, ref, i) > DIFF_T) { changed[i] = 1; n++; }
    }
    if (n < minDart) { setStatus('Watching for darts'); return; }
    if (n > maxDart) {
      // Someone stepped in front (e.g. to pull darts). If the board is now empty again, the turn's darts are out.
      if (dartsOnBoard > 0 && changedCount(cur, boardRef) < minDart) dartsPulled(cur);
      else setStatus('Board changed — watching again');
      return;
    }

    const all = blobs(changed);
    if (!all.length || all[0].length < minDart * 0.6) { setStatus('Watching for darts'); return; }
    const blob = mergeNearby(all);
    // Darts being pulled: where the picture changed, it now looks like the empty board again.
    let backToBoard = 0;
    for (const i of blob) if (delta(cur, boardRef, i) <= DIFF_T) backToBoard++;
    if (backToBoard / blob.length > 0.6) { dartsPulled(cur); return; }
    dartsOnBoard++;
    const pts = blob.map((i) => [i % PW, (i / PW) | 0]);
    const [tx, ty] = tipOf(pts);
    const [bx, by] = apply(Hn2b, (tx + 0.5) / PW, (ty + 0.5) / PH);
    debug.push({ tip: [tx, ty], board: [bx, by], size: blob.length });
    if (debug.length > 20) debug.shift();
    logHit(scoreAt(bx, by), [(tx + 0.5) / PW, (ty + 0.5) / PH], true);
  }

  /** A dark shaft over a dark segment leaves a gap, splitting one dart into pieces.
   *  Join the pieces close to the biggest one. */
  function mergeNearby(comps) {
    const box = (c) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const i of c) { const x = i % PW, y = (i / PW) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      return [x0, y0, x1, y1];
    };
    const main = box(comps[0]);
    const reach = Math.max(12, Math.round(PW * 0.06));
    let merged = comps[0];
    for (const c of comps.slice(1)) {
      if (c.length < 4) continue;
      const b = box(c);
      const gx = Math.max(0, b[0] - main[2], main[0] - b[2]);
      const gy = Math.max(0, b[1] - main[3], main[1] - b[3]);
      if (Math.max(gx, gy) <= reach) merged = merged.concat(c);
    }
    return merged;
  }

  /** Pulling darts ends the turn: move on if the team had thrown 1–2 darts. */
  function dartsPulled(cur) {
    if (changedCount(cur, boardRef) < Math.max(10, mask.length * 0.0005)) boardRef = cur;
    dartsOnBoard = 0;
    const app = window.CricketApp;
    const s = app && app.state;
    if (s && s.winner === null && s.darts.length > 0 && s.darts.length < 3) {
      app.next();
      toast(`Darts pulled — ${app.state.teams[app.state.turn].name} to throw`);
    } else {
      setStatus('Darts pulled — watching for darts');
    }
    render();
  }

  /** Keep pixels with ≥2 changed neighbours, then group them into blobs (pixel indices), largest first.
   *  Grouping runs on a slightly dilated mask so a thin point that breaks away from the barrel
   *  still belongs to its dart. */
  function blobs(changed) {
    const clean = new Uint8Array(changed.length);
    for (let y = 1; y < PH - 1; y++) {
      for (let x = 1; x < PW - 1; x++) {
        const i = y * PW + x;
        if (!changed[i]) continue;
        const c = changed[i - 1] + changed[i + 1] + changed[i - PW] + changed[i + PW] +
          changed[i - PW - 1] + changed[i - PW + 1] + changed[i + PW - 1] + changed[i + PW + 1];
        if (c >= 2) clean[i] = 1;
      }
    }
    const grow = new Uint8Array(clean.length);
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      if (!clean[y * PW + x]) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < PW && ny < PH) grow[ny * PW + nx] = 1;
      }
    }
    const seen = new Uint8Array(clean.length);
    const out = [];
    const stack = [];
    for (let s = 0; s < clean.length; s++) {
      if (!grow[s] || seen[s]) continue;
      const comp = [];
      stack.push(s); seen[s] = 1;
      while (stack.length) {
        const i = stack.pop();
        if (clean[i]) comp.push(i);
        const x = i % PW, y = (i / PW) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= PW || ny >= PH) continue;
          const j = ny * PW + nx;
          if (grow[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        }
      }
      out.push(comp);
    }
    return out.sort((a, b) => b.length - a.length);
  }

  /** Estimate the dart tip: the narrow end of the blob along its main axis
   *  (the flights at the back are wide, the point is thin). */
  function tipOf(pts) {
    let mx = 0, my = 0;
    for (const [x, y] of pts) { mx += x; my += y; }
    mx /= pts.length; my /= pts.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of pts) { const dx = x - mx, dy = y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const tr = sxx + syy, det = sxx * syy - sxy * sxy;
    const l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr - l1;
    if (l1 < 1e-6 || l1 < 2.5 * Math.max(l2, 1e-6)) return [mx, my]; // round blob: dart points at the camera
    let ex = sxy, ey = l1 - sxx;
    if (Math.abs(ex) + Math.abs(ey) < 1e-9) { ex = 1; ey = 0; }
    const len = Math.hypot(ex, ey); ex /= len; ey /= len;
    const proj = pts.map(([x, y]) => [(x - mx) * ex + (y - my) * ey, -(x - mx) * ey + (y - my) * ex, x, y]);
    proj.sort((a, b) => a[0] - b[0]);
    const span = proj[proj.length - 1][0] - proj[0][0];
    const endWidth = (sel) => {
      if (!sel.length) return 0;
      let lo = Infinity, hi = -Infinity;
      for (const p of sel) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
      return hi - lo;
    };
    const cut = span * 0.2;
    const lowEnd = proj.filter((p) => p[0] <= proj[0][0] + cut);
    const highEnd = proj.filter((p) => p[0] >= proj[proj.length - 1][0] - cut);
    const k = Math.max(1, Math.round(proj.length * 0.03));
    const endPoint = (sel) => {
      let x = 0, y = 0;
      for (const p of sel) { x += p[2]; y += p[3]; }
      return [x / sel.length, y / sel.length];
    };
    const lowTip = endPoint(proj.slice(0, k)), highTip = endPoint(proj.slice(-k));
    const wLow = endWidth(lowEnd), wHigh = endWidth(highEnd);
    if (wLow <= wHigh * 0.7) return lowTip;
    if (wHigh <= wLow * 0.7) return highTip;
    // Widths too close to call (e.g. the flight is partly hidden behind another dart):
    // darts sit tail-up in the board, so the end lower on the board (larger board y) is the point.
    const yLow = apply(Hn2b, (lowTip[0] + 0.5) / PW, (lowTip[1] + 0.5) / PH)[1];
    const yHigh = apply(Hn2b, (highTip[0] + 0.5) / PW, (highTip[1] + 0.5) / PH)[1];
    return yLow >= yHigh ? lowTip : highTip;
  }

  // ---------------- logging ----------------
  function logHit(hit, normPoint, automatic) {
    const app = window.CricketApp;
    if (!app || !app.state || app.state.winner !== null) return;
    const team = app.state.teams[app.state.turn].name;
    if (hit.target) app.throwDart(hit.target, hit.multiplier); else app.miss();
    markers.push({ p: normPoint, label: hit.label, until: Date.now() + 4000 });
    const counts = hit.target ? '' : ' — miss for Cricket';
    toast(`${automatic ? '🎯 ' : ''}${team}: ${hit.label}${counts}`);
    setStatus('Watching for darts');
    render();
  }

  // ---------------- UI ----------------
  function setStatus(text) { const el = $('cam-status'); if (el && el.textContent !== text) el.textContent = text; }

  function toast(text) {
    $('cam-toast-text').textContent = text;
    $('cam-toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('cam-toast').hidden = true; }, 5000);
  }

  function videoRect() {
    const v = $('cam-video');
    const ew = v.clientWidth, eh = v.clientHeight, vw = v.videoWidth || 16, vh = v.videoHeight || 9;
    const s = Math.min(ew / vw, eh / vh);
    const dw = vw * s, dh = vh * s;
    return { x: (ew - dw) / 2, y: (eh - dh) / 2, w: dw, h: dh };
  }
  const toScreen = (r, [nx, ny]) => [r.x + nx * r.w, r.y + ny * r.h];
  const toNorm = (r, px, py) => [(px - r.x) / r.w, (py - r.y) / r.h];

  function drawOverlay() {
    const c = $('cam-overlay');
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const r = videoRect();

    if (Hb2n && mode !== 'calibrate') {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = withAlpha(css('--color-success', '#2fa36b'), 0.9);
      for (const rad of [R.innerBull, R.outerBull, R.trebleIn, R.trebleOut, R.doubleIn, R.doubleOut]) {
        ctx.beginPath();
        for (let a = 0; a <= 64; a++) {
          const t = (a / 64) * Math.PI * 2;
          const [sx, sy] = toScreen(r, apply(Hb2n, rad * Math.sin(t), -rad * Math.cos(t)));
          a ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = withAlpha(css('--color-success', '#2fa36b'), 0.5);
      for (let i = 0; i < 20; i++) {
        const t = ((i * 18 + 9) * Math.PI) / 180;
        const [ax, ay] = toScreen(r, apply(Hb2n, R.outerBull * Math.sin(t), -R.outerBull * Math.cos(t)));
        const [bx, by] = toScreen(r, apply(Hb2n, R.doubleOut * Math.sin(t), -R.doubleOut * Math.cos(t)));
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      }
      // label the 20 so orientation is obvious
      const [lx, ly] = toScreen(r, apply(Hb2n, 0, -R.doubleOut - 14));
      ctx.fillStyle = css('--on-primary', '#fff'); ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('20', lx, ly);
    }

    const handles = mode === 'calibrate' ? draft : mode === 'adjust' ? calPoints : [];
    (handles || []).forEach((p, i) => {
      const [sx, sy] = toScreen(r, p);
      ctx.fillStyle = withAlpha(css('--color-primary', '#e8473b'), 0.9);
      ctx.beginPath(); ctx.arc(sx, sy, mode === 'adjust' ? 12 : 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = css('--on-primary', '#fff'); ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), sx, sy);
    });

    const now = Date.now();
    markers = markers.filter((m) => m.until > now);
    for (const m of markers) {
      const [sx, sy] = toScreen(r, m.p);
      ctx.strokeStyle = css('--marker', '#ffd400'); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(sx, sy, 10, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = css('--marker', '#ffd400'); ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'left';
      ctx.fillText(m.label, sx + 14, sy);
    }
  }

  function render() {
    if (!active) return;
    const app = window.CricketApp;
    const s = app && app.state;
    const prompt = $('cam-prompt');
    if (mode === 'calibrate') {
      prompt.hidden = false;
      prompt.textContent = `Calibrate ${draft.length + 1}/4: tap the outside edge of the double ring at the ${CAL_TARGETS[draft.length].label}.`;
      setStatus('Calibrating');
    } else if (mode === 'adjust') {
      prompt.hidden = false;
      prompt.textContent = 'Drag the red dots until the green rings line up with the board, then tap Done.';
      setStatus('Adjusting');
    } else {
      prompt.hidden = true;
    }
    $('cam-adjust').textContent = mode === 'adjust' ? 'Done' : 'Adjust';
    $('cam-adjust').hidden = mode === 'calibrate';
    if (s) {
      const team = s.teams[s.turn];
      if (app.teamColor) $('cam').style.setProperty('--team', app.teamColor(s.turn));
      $('cam-turn').textContent = s.winner !== null ? `${s.teams[s.winner].name} wins!` : team.name;
      $('cam-dots').innerHTML = Array.from({ length: 3 }, (_, i) => `<span class="dot${i < s.darts.length ? ' used' : ''}"></span>`).join('');
      $('cam-undo').disabled = !app.canUndo();
    }
    drawOverlay();
  }

  // pointer handling: calibrate taps, adjust drags, live taps log a dart manually
  function onPointerDown(e) {
    if (!active) return;
    const rect = $('cam-overlay').getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    const r = videoRect();
    const n = toNorm(r, px, py);
    if (n[0] < 0 || n[0] > 1 || n[1] < 0 || n[1] > 1) return;
    if (mode === 'calibrate') {
      draft.push(n);
      if (draft.length === 4) { calPoints = draft; draft = []; saveCal(); setHomography(); mode = 'adjust'; }
      render();
    } else if (mode === 'adjust') {
      let best = -1, bestD = 40;
      calPoints.forEach((p, i) => { const [sx, sy] = toScreen(r, p); const d = Math.hypot(sx - px, sy - py); if (d < bestD) { bestD = d; best = i; } });
      dragIdx = best;
      if (best >= 0) $('cam-overlay').setPointerCapture(e.pointerId);
    } else if (mode === 'live' && Hn2b) {
      const [bx, by] = apply(Hn2b, n[0], n[1]);
      logHit(scoreAt(bx, by), n, false);
    }
  }
  function onPointerMove(e) {
    if (mode !== 'adjust' || dragIdx < 0) return;
    const rect = $('cam-overlay').getBoundingClientRect();
    const r = videoRect();
    calPoints[dragIdx] = toNorm(r, e.clientX - rect.left, e.clientY - rect.top);
    const board = CAL_TARGETS.map((t) => t.board);
    Hb2n = homography(board, calPoints);
    drawOverlay();
  }
  function onPointerUp() {
    if (dragIdx >= 0) { dragIdx = -1; saveCal(); setHomography(); }
  }

  function wire() {
    const ov = $('cam-overlay');
    ov.addEventListener('pointerdown', onPointerDown);
    ov.addEventListener('pointermove', onPointerMove);
    ov.addEventListener('pointerup', onPointerUp);
    ov.addEventListener('pointercancel', onPointerUp);
    $('cam-back').addEventListener('click', () => { location.hash = 'game'; });
    $('cam-recal').addEventListener('click', () => { calPoints = null; draft = []; setHomography(); mode = 'calibrate'; render(); });
    $('cam-adjust').addEventListener('click', () => {
      mode = mode === 'adjust' ? 'live' : 'adjust';
      if (mode === 'live') { setHomography(); toast('Calibrated. Throw away! Tap a dart on screen to log it by hand.'); }
      render();
    });
    $('cam-undo').addEventListener('click', () => { window.CricketApp.undo(); render(); });
    $('cam-toast-undo').addEventListener('click', () => { window.CricketApp.undo(); $('cam-toast').hidden = true; render(); });
    $('cam-miss').addEventListener('click', () => { window.CricketApp.miss(); render(); });
    $('cam-next').addEventListener('click', () => { window.CricketApp.next(); render(); });
    window.addEventListener('resize', drawOverlay);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();

  window.CricketCam = { start, stop, render, scoreAt, homography, apply, debug };
})();
