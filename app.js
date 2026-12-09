/* Cricket Darts — no build step, no dependencies. */
(() => {
  'use strict';

  const TARGETS = [20, 19, 18, 17, 16, 15, 25]; // 25 = Bull
  const STATE_KEY = 'cricket.state.v1';
  const WATCH_KEY = 'cricket.watch.v1';
  const MAX_TEAMS = 4;
  const DARTS_PER_TURN = 3;

  // Design tokens live in styles.css (:root); read them here so colours have one home.
  const rootStyle = getComputedStyle(document.documentElement);
  const token = (name, fallback) => rootStyle.getPropertyValue(name).trim() || fallback;
  const TEAM_COLORS = [ // red, blue, amber, purple
    token('--team-1', '#e8473b'), token('--team-2', '#3a9bdc'), token('--team-3', '#e5a93b'), token('--team-4', '#a970e6'),
  ];
  const $ = (id) => document.getElementById(id);
  // A team keeps its colour through rematches (stored as `color` on the team); setup chips use position.
  const teamColor = (i) => {
    const c = state && state.teams[i] && Number.isInteger(state.teams[i].color) ? state.teams[i].color : i;
    return TEAM_COLORS[c % TEAM_COLORS.length];
  };
  const setupColor = (i) => TEAM_COLORS[i % TEAM_COLORS.length];
  const label = (t) => (t === 25 ? 'Bull' : String(t));
  const short = (t) => (t === 25 ? 'B' : String(t));

  // ---------- storage ----------
  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
  }

  // ---------- state ----------
  let state = load(STATE_KEY, null);
  let watchPrefs = load(WATCH_KEY, { rotation: 0, twoSided: false });
  let setupDraft = {
    names: state ? state.teams.map((t) => t.name) : ['Team 1', 'Team 2'],
    usePoints: state ? state.usePoints : false,
  };

  function newGame(names, usePoints, colors = names.map((_, i) => i)) {
    return {
      teams: names.map((name, i) => ({
        name,
        color: colors[i],
        marks: Object.fromEntries(TARGETS.map((t) => [t, 0])),
        points: 0,
        counted: 0, // marks that counted (closing + scoring), for marks-per-round
      })),
      usePoints,
      turn: 0,
      round: 1,
      darts: [], // darts thrown this turn: {t, m} or {miss:true}
      winner: null,
      history: [],
    };
  }

  function snapshot() {
    const { history, ...rest } = state;
    return JSON.stringify(rest);
  }

  function commit() {
    save(STATE_KEY, state);
    render();
  }

  function pushHistory() {
    state.history.push(snapshot());
    if (state.history.length > 300) state.history.shift();
  }

  function closedByAll(t) {
    return state.teams.every((team) => team.marks[t] >= 3);
  }

  function isDead(t) {
    // A number nobody can usefully hit any more.
    return closedByAll(t);
  }

  function checkWinner() {
    const teams = state.teams;
    for (let i = 0; i < teams.length; i++) {
      const done = TARGETS.every((t) => teams[i].marks[t] >= 3);
      if (!done) continue;
      if (!state.usePoints) return i;
      const best = Math.max(...teams.map((x) => x.points));
      if (teams[i].points >= best) return i;
    }
    return null;
  }

  function throwDart(t, m) {
    if (state.winner !== null || state.darts.length >= DARTS_PER_TURN) return;
    pushHistory();
    const team = state.teams[state.turn];
    const before = team.marks[t];
    const needed = Math.max(0, 3 - before);
    team.marks[t] = Math.min(3, before + m);
    const extra = m - needed;
    let scored = 0;
    if (state.usePoints && extra > 0) {
      const opponentsOpen = state.teams.some((x, i) => i !== state.turn && x.marks[t] < 3);
      if (opponentsOpen) {
        scored = extra * t;
        team.points += scored;
      }
    }
    if (typeof team.counted === 'number') team.counted += Math.min(m, needed) + (scored ? extra : 0);
    state.darts.push({ t, m, scored });
    state.winner = checkWinner();
    if (state.winner === null && state.darts.length >= DARTS_PER_TURN) {
      advance(false);
    }
    commit();
  }

  function miss() {
    if (state.winner !== null || state.darts.length >= DARTS_PER_TURN) return;
    pushHistory();
    state.darts.push({ miss: true });
    if (state.darts.length >= DARTS_PER_TURN) advance(false);
    commit();
  }

  function advance(withHistory = true) {
    if (withHistory) pushHistory();
    state.darts = [];
    state.turn = (state.turn + 1) % state.teams.length;
    if (state.turn === 0) state.round += 1;
    flashTurn();
  }

  function undo() {
    const prev = state.history.pop();
    if (!prev) return;
    const history = state.history;
    state = { ...JSON.parse(prev), history };
    commit();
  }

  // ---------- rendering helpers ----------
  /** Chalk mark. Strokes numbered above `from` get the draw-in animation. */
  function markSvg(n, from = n) {
    if (!n) return '';
    const shapes = [
      '<line x1="22" y1="78" x2="78" y2="22" pathLength="1"',
      '<line x1="22" y1="22" x2="78" y2="78" pathLength="1"',
      '<circle cx="50" cy="50" r="42" pathLength="1" transform="rotate(-90 50 50)"',
    ];
    const parts = shapes.slice(0, Math.min(n, 3)).map((sh, k) =>
      `${sh}${k >= from ? ` class="draw" style="animation-delay:${(k - from) * 0.12}s"` : ''}/>`);
    return `<svg class="mark m${n}" viewBox="0 0 100 100" aria-label="${n} mark${n > 1 ? 's' : ''}">${parts.join('')}</svg>`;
  }

  // Marks as last rendered, so only new strokes animate.
  let shownMarks = null;
  function marksBefore() {
    const before = shownMarks;
    shownMarks = state.teams.map((t) => ({ ...t.marks }));
    if (!before || before.length !== state.teams.length) return state.teams.map((t) => ({ ...t.marks }));
    return before;
  }

  /** Marks per round: counted marks / rounds this team has started. */
  function mpr(i) {
    // Games saved before MPR existed have no `counted` total; show a dash rather than a wrong 0.0.
    if (typeof state.teams[i].counted !== 'number') return '–';
    const rounds = Math.max(1, state.round - (i > state.turn ? 1 : 0));
    return (state.teams[i].counted / rounds).toFixed(1);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Builds the scoreboard grid. Two teams use the classic chalkboard layout
  // (team | number | team); more teams put numbers first.
  function boardHtml({ showPoints, before = null, showMpr = false }) {
    const teams = state.teams;
    const twoUp = teams.length === 2;
    const order = twoUp ? ['t0', 'num', 't1'] : ['num', ...teams.map((_, i) => 't' + i)];
    const cols = order.map((c) => (c === 'num' ? 'minmax(0,0.8fr)' : 'minmax(0,1fr)')).join(' ');

    const cell = (c, t) => {
      if (c === 'num') {
        return `<div class="cell num${isDead(t) ? ' dead' : ''}">${short(t)}</div>`;
      }
      const i = +c.slice(1);
      const active = i === state.turn && state.winner === null;
      const n = teams[i].marks[t];
      const prevN = before ? Math.min(before[i][t] ?? n, n) : n;
      const closedNow = prevN < 3 && n >= 3;
      return `<div class="cell marks${active ? ' active' : ''}${isDead(t) ? ' dead' : ''}${closedNow ? ' closed-now' : ''}" style="--team:${teamColor(i)}">${markSvg(n, prevN)}</div>`;
    };

    const rows = 1 + TARGETS.length + (showPoints ? 1 : 0);
    let html = `<div class="grid" style="grid-template-columns:${cols};--rows:${rows}">`;
    // header
    html += order.map((c) => {
      if (c === 'num') return '<div class="cell head num-head"></div>';
      const i = +c.slice(1);
      const active = i === state.turn && state.winner === null;
      const win = state.winner === i;
      const sub = showMpr ? `<small>${mpr(i)} MPR</small>` : '';
      return `<div class="cell head team-name${active ? ' active' : ''}${win ? ' win' : ''}" style="--team:${teamColor(i)}"><span>${esc(teams[i].name)}</span>${sub}</div>`;
    }).join('');
    for (const t of TARGETS) html += order.map((c) => cell(c, t)).join('');
    if (showPoints) {
      html += order.map((c) => {
        if (c === 'num') return '<div class="cell pts-label">Pts</div>';
        const i = +c.slice(1);
        return `<div class="cell pts">${teams[i].points}</div>`;
      }).join('');
    }
    html += '</div>';
    return html;
  }

  function dartText(d) {
    if (d.miss) return 'Miss';
    const prefix = d.t === 25 ? (d.m === 2 ? 'D-' : '') : ['', '', 'D', 'T'][d.m];
    return prefix + label(d.t) + (d.scored ? ` +${d.scored}` : '');
  }

  // ---------- screens ----------
  function show(id) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  }

  function route() {
    const hash = location.hash.replace('#', '');
    if (!state || hash === 'setup') {
      if (window.CricketCam) window.CricketCam.stop();
      show('setup');
      renderSetup();
      releaseWakeLock();
    } else if (hash === 'watch') {
      if (window.CricketCam) window.CricketCam.stop();
      show('watch');
      renderWatch();
      requestWakeLock();
    } else if (hash === 'cam') {
      releaseWakeLock();
      show('cam');
      if (window.CricketCam) window.CricketCam.start();
    } else {
      if (window.CricketCam) window.CricketCam.stop();
      show('game');
      renderGame();
      releaseWakeLock();
    }
  }

  function render() {
    const hash = location.hash.replace('#', '');
    if (!state) return;
    if (hash === 'watch') renderWatch();
    else if (hash === 'cam') { if (window.CricketCam) window.CricketCam.render(); }
    else if (hash !== 'setup') renderGame();
  }

  // ---------- setup ----------
  function renderSetup() {
    const wrap = $('team-inputs');
    wrap.innerHTML = setupDraft.names.map((n, i) => `
      <div class="team-row" style="--team:${setupColor(i)}">
        <i class="chip" aria-hidden="true"></i>
        <input class="team-input" data-i="${i}" value="${esc(n)}" maxlength="24"
               placeholder="Team ${i + 1}" autocomplete="off" enterkeyhint="done">
        ${setupDraft.names.length > 2 ? `<button class="btn ghost small remove" data-i="${i}" aria-label="Remove team">✕</button>` : ''}
      </div>`).join('');
    $('add-team').hidden = setupDraft.names.length >= MAX_TEAMS;
    $('use-points').checked = setupDraft.usePoints;
    $('points-hint').textContent = setupDraft.usePoints
      ? 'Points: extra marks on a number you closed score its value until opponents close it. Close everything with the most (or tied) points to win.'
      : 'No points: first team to close 15–20 and Bull wins.';
  }

  $('team-inputs').addEventListener('input', (e) => {
    if (e.target.classList.contains('team-input')) setupDraft.names[+e.target.dataset.i] = e.target.value;
  });
  $('team-inputs').addEventListener('click', (e) => {
    const btn = e.target.closest('.remove');
    if (!btn) return;
    setupDraft.names.splice(+btn.dataset.i, 1);
    renderSetup();
  });
  $('add-team').addEventListener('click', () => {
    setupDraft.names.push(`Team ${setupDraft.names.length + 1}`);
    renderSetup();
    const inputs = document.querySelectorAll('.team-input');
    inputs[inputs.length - 1].select();
  });
  $('use-points').addEventListener('change', (e) => {
    setupDraft.usePoints = e.target.checked;
    renderSetup();
  });
  $('start').addEventListener('click', () => {
    const names = setupDraft.names.map((n, i) => n.trim() || `Team ${i + 1}`);
    setupDraft.names = names;
    state = newGame(names, setupDraft.usePoints);
    shownMarks = null;
    save(STATE_KEY, state);
    // Assigning the same hash fires no hashchange, so route directly in that case.
    if (location.hash === '#game') route(); else location.hash = 'game';
  });

  // ---------- game ----------
  function renderGame() {
    const team = state.teams[state.turn];
    const color = teamColor(state.turn);
    document.getElementById('game').style.setProperty('--team', color);
    $('turn-label').innerHTML = state.winner === null
      ? `<span class="who">${esc(team.name)}</span><span class="round">Round ${state.round}</span>`
      : `<span class="who">Game over</span>`;
    $('board').innerHTML = boardHtml({ showPoints: state.usePoints, before: marksBefore(), showMpr: true });

    $('dart-dots').innerHTML = Array.from({ length: DARTS_PER_TURN }, (_, i) =>
      `<span class="dot${i < state.darts.length ? ' used' : ''}"></span>`).join('');
    $('turn-log').textContent = state.darts.length ? state.darts.map(dartText).join('  ·  ') : `${team.name} to throw`;

    $('pad').innerHTML = TARGETS.map((t) => {
      const mine = team.marks[t];
      const dead = isDead(t) || (!state.usePoints && mine >= 3);
      const buttons = (t === 25 ? [1, 2] : [1, 2, 3]).map((m) => {
        const txt = t === 25 ? (m === 1 ? '25' : '50') : ['', 'S', 'D', 'T'][m];
        return `<button class="hit m${m}" data-t="${t}" data-m="${m}">${txt}</button>`;
      }).join('');
      return `<div class="pad-row${dead ? ' dead' : ''}">
        <div class="pad-label"><span>${label(t)}</span><span class="pad-mine">${markSvg(mine)}</span></div>
        <div class="pad-btns${t === 25 ? ' bull' : ''}">${buttons}</div>
      </div>`;
    }).join('');

    const full = state.darts.length >= DARTS_PER_TURN;
    for (const b of document.querySelectorAll('.hit')) b.disabled = state.winner !== null || full;
    $('miss').disabled = state.winner !== null || full;
    $('next').disabled = state.winner !== null;
    $('undo').disabled = state.history.length === 0;

    const wasHidden = $('winner').hidden;
    $('winner').hidden = state.winner === null;
    if (state.winner !== null) {
      $('winner-name').textContent = state.teams[state.winner].name;
      $('winner-name').style.color = teamColor(state.winner);
      $('winner-stats').innerHTML = `<div class="ws-row ws-head"><span></span><span>Closed</span><span>MPR</span>${state.usePoints ? '<span>Pts</span>' : ''}</div>` +
        state.teams.map((t, i) => `<div class="ws-row${i === state.winner ? ' ws-win' : ''}">
          <span><i class="chip" style="background:${teamColor(i)}"></i>${esc(t.name)}</span>
          <span>${TARGETS.filter((x) => t.marks[x] >= 3).length}/7</span><span>${mpr(i)}</span>${state.usePoints ? `<span>${t.points}</span>` : ''}
        </div>`).join('') + `<div class="ws-foot">${state.round} round${state.round === 1 ? '' : 's'}</div>`;
      if (wasHidden) { confetti(); $('turn-banner').classList.remove('show'); clearTimeout(flashTimer); }
    }
  }

  function confetti() {
    const box = $('confetti');
    const colors = [...TEAM_COLORS, token('--color-success', '#2fa36b'), token('--chalk', '#f4f1e6')];
    box.innerHTML = Array.from({ length: 60 }, (_, i) => {
      const left = Math.random() * 100, delay = Math.random() * 0.6, dur = 1.8 + Math.random() * 1.4;
      const rot = Math.round(Math.random() * 720 - 360), drift = Math.round(Math.random() * 120 - 60);
      return `<i style="left:${left}%;background:${colors[i % colors.length]};animation-delay:${delay}s;animation-duration:${dur}s;--rot:${rot}deg;--drift:${drift}px"></i>`;
    }).join('');
  }

  let flashTimer;
  function flashTurn() {
    const banner = $('turn-banner');
    if (!banner) return; // page markup from an older cached version
    banner.textContent = `${state.teams[state.turn].name} to throw`;
    banner.style.setProperty('--team', teamColor(state.turn));
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => banner.classList.remove('show'), 1100);
  }

  $('pad').addEventListener('click', (e) => {
    const b = e.target.closest('.hit');
    if (!b || b.disabled) return;
    if (navigator.vibrate) navigator.vibrate(15);
    throwDart(+b.dataset.t, +b.dataset.m);
  });
  $('miss').addEventListener('click', miss);
  $('next').addEventListener('click', () => { advance(true); commit(); });
  $('undo').addEventListener('click', undo);
  $('undo-win').addEventListener('click', undo);
  $('rematch').addEventListener('click', () => {
    // Rotate who throws first so a different team starts.
    const names = state.teams.map((t) => t.name);
    const colors = state.teams.map((t, i) => (Number.isInteger(t.color) ? t.color : i));
    names.push(names.shift());
    colors.push(colors.shift());
    state = newGame(names, state.usePoints, colors);
    shownMarks = null;
    $('confetti').innerHTML = '';
    commit();
  });
  $('menu-btn').addEventListener('click', () => {
    if (state.winner === null && state.history.length && !confirm('Leave this game and set up a new one?')) return;
    setupDraft.names = state.teams.map((t) => t.name);
    setupDraft.usePoints = state.usePoints;
    location.hash = 'setup';
  });
  $('watch-btn').addEventListener('click', () => { location.hash = 'watch'; });
  $('cam-btn').addEventListener('click', () => { location.hash = 'cam'; });

  // Bridge for camera.js (auto-scoring) so it scores through the same game logic.
  window.CricketApp = {
    get state() { return state; },
    throwDart,
    miss,
    undo,
    next() { if (state && state.winner === null) { advance(true); commit(); } },
    canUndo() { return !!(state && state.history.length); },
    teamColor,
  };

  // ---------- watch ----------
  function watchBoard(before) {
    const team = state.teams[state.turn];
    const status = state.winner !== null
      ? `<span class="w-win">${esc(state.teams[state.winner].name)} wins</span>`
      : `<span style="color:${teamColor(state.turn)}">${esc(team.name)}</span><span class="w-darts">${'●'.repeat(state.darts.length)}${'○'.repeat(DARTS_PER_TURN - state.darts.length)}</span>`;
    return `<div class="w-board">
      ${boardHtml({ showPoints: state.usePoints, before })}
      <div class="w-status">${status}</div>
    </div>`;
  }

  function renderWatch() {
    const stage = $('watch-stage');
    stage.className = `watch-stage rot-${watchPrefs.rotation}${watchPrefs.twoSided ? ' two' : ''}`;
    const before = marksBefore();
    stage.innerHTML = watchPrefs.twoSided
      ? `<div class="half flip">${watchBoard(before)}</div><div class="half">${watchBoard(before)}</div>`
      : `<div class="half">${watchBoard(before)}</div>`;
    $('w-mode').textContent = watchPrefs.twoSided ? 'One-sided' : 'Two-sided';
  }

  $('w-rotate').addEventListener('click', () => {
    watchPrefs.rotation = (watchPrefs.rotation + 90) % 360;
    save(WATCH_KEY, watchPrefs);
    renderWatch();
  });
  $('w-mode').addEventListener('click', () => {
    watchPrefs.twoSided = !watchPrefs.twoSided;
    save(WATCH_KEY, watchPrefs);
    renderWatch();
  });
  $('w-full').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  });
  $('w-exit').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    location.hash = 'game';
  });

  // Controls fade out after a few seconds so the board is unobstructed; tap to bring back.
  let idleTimer;
  function wakeControls() {
    $('watch-controls').classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => $('watch-controls').classList.add('idle'), 4000);
  }
  $('watch').addEventListener('pointerdown', wakeControls);

  let wakeLock = null;
  async function requestWakeLock() {
    wakeControls();
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        const lock = await navigator.wakeLock.request('screen');
        // Release if the user left Watch, the game vanished, or another request already holds a lock.
        if (location.hash !== '#watch' || !state || wakeLock) { lock.release().catch(() => {}); return; }
        wakeLock = lock;
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (e) { /* not allowed; fine */ }
  }
  function releaseWakeLock() {
    if (wakeLock) wakeLock.release().catch(() => {});
    wakeLock = null;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && location.hash === '#watch') requestWakeLock();
  });

  // ---------- live sync between tabs/windows on this device ----------
  window.addEventListener('storage', (e) => {
    if (e.key === STATE_KEY) {
      const hadState = !!state;
      state = load(STATE_KEY, null);
      // A game appearing (or disappearing) changes which screen shows, so re-route.
      if (state && hadState) render(); else route();
    } else if (e.key === WATCH_KEY) {
      watchPrefs = load(WATCH_KEY, watchPrefs);
      if (location.hash === '#watch') renderWatch();
    }
  });

  // ---------- install as an app ----------
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    $('install').hidden = false;
  });
  $('install').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null;
    $('install').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('install').hidden = true; });
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('ios-install').hidden = !(isIOS && !standalone);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  window.addEventListener('hashchange', route);
  route();
})();
