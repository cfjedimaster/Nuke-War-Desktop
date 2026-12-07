// WOPR Desktop Application Controller
// Strictly vanilla JS using document.querySelector, native menu & store integration,
// and efficient visibility-aware animation loop.

(() => {
const { WoprAudio, WoprSimulation, WoprRenderer } = window.WOPR;

const q = (selector) => document.querySelector(selector);

const els = {
  stage: q('[data-el="display-stage"]'),
  canvas: q('[data-el="tactical-canvas"]'),
  scenarioName: q('[data-el="scenario-name"]'),
  defconBox: q('[data-el="defcon-box"]'),
  defconVal: q('[data-el="defcon-val"]'),
  simClock: q('[data-el="sim-clock"]'),
  gameNum: q('[data-el="game-num"]'),
  pauseBtn: q('[data-el="pause-btn"]'),
  pausedBanner: q('[data-el="paused-banner"]'),
  phaseTag: q('[data-el="phase-tag"]'),
  logFeed: q('[data-el="log-feed"]'),
  usLaunched: q('[data-el="us-launched"]'),
  usActive: q('[data-el="us-active"]'),
  usHits: q('[data-el="us-hits"]'),
  usMt: q('[data-el="us-mt"]'),
  usCas: q('[data-el="us-cas"]'),
  usSilos: q('[data-el="us-silos"]'),
  ussrLaunched: q('[data-el="ussr-launched"]'),
  ussrActive: q('[data-el="ussr-active"]'),
  ussrHits: q('[data-el="ussr-hits"]'),
  ussrMt: q('[data-el="ussr-mt"]'),
  ussrCas: q('[data-el="ussr-cas"]'),
  ussrSilos: q('[data-el="ussr-silos"]'),
};

const hasNative = typeof window !== 'undefined' && typeof window.tiny !== 'undefined';

const prefs = {
  phosphor: 'norad',
  pace: 'standard',
  sound: false,
  scanlines: true,
  borders: true,
  alwaysOnTop: false,
};

const audio = new WoprAudio();
const renderer = new WoprRenderer(els.canvas);

let sim = null;
let rafId = null;
let lastFrameMs = 0;
let lastHudSignature = '';
let stageSkipped = false;

function formatClock(sec) {
  const mins = String(Math.floor(sec / 60)).padStart(2, '0');
  const rem = String(Math.floor(sec % 60)).padStart(2, '0');
  return `T+${mins}:${rem}`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function applyPrefsToView() {
  document.documentElement.dataset.theme = prefs.phosphor;
  document.documentElement.dataset.scanlines = prefs.scanlines ? 'on' : 'off';
  renderer.setTheme(prefs.phosphor);
  renderer.setShowBorders(prefs.borders);
  audio.setEnabled(prefs.sound);
  if (sim) {
    sim.setPace(prefs.pace);
  }
  if (hasNative && window.tiny.win?.setAlwaysOnTop) {
    window.tiny.win.setAlwaysOnTop(prefs.alwaysOnTop);
  }
  syncMenuChecks();
}

function persistPrefs() {
  if (hasNative && window.tiny.api?.call) {
    window.tiny.api.call('savePrefs', { ...prefs }).catch(() => {});
  }
}

function syncPauseUI() {
  if (!sim) return;
  els.pauseBtn.textContent = sim.paused ? 'RESUME' : 'PAUSE';
  els.pausedBanner.hidden = !sim.paused;
  if (hasNative && window.tiny.menu?.update) {
    window.tiny.menu.update('sim-pause', { label: sim.paused ? 'Resume Simulation' : 'Pause Simulation' }).catch(() => {});
  }
}

function buildMenuSpec() {
  return [
    {
      title: 'Simulation',
      items: [
        { id: 'sim-pause', label: 'Pause Simulation', key: 'p' },
        { id: 'sim-next', label: 'Next Scenario', key: 'n' },
        { id: 'sim-assess', label: 'Jump to Assessment', key: 'e' },
        { separator: true },
        {
          id: 'pace-menu',
          label: 'Simulation Pace',
          submenu: [
            { id: 'pace-slow', label: 'Slow (Contemplative)', checked: prefs.pace === 'slow' },
            { id: 'pace-standard', label: 'Standard (Watchable)', checked: prefs.pace === 'standard' },
            { id: 'pace-brisk', label: 'Brisk', checked: prefs.pace === 'brisk' },
          ],
        },
        { id: 'sim-sound', label: 'Sound Effects', key: 'm', checked: prefs.sound },
      ],
    },
    {
      title: 'Display',
      items: [
        { id: 'theme-norad', label: 'NORAD Cyan-Blue (1983)', key: '1', checked: prefs.phosphor === 'norad' },
        { id: 'theme-green', label: 'P31 Phosphor Green', key: '2', checked: prefs.phosphor === 'green' },
        { id: 'theme-amber', label: 'P3 Phosphor Amber', key: '3', checked: prefs.phosphor === 'amber' },
        { separator: true },
        { id: 'disp-borders', label: 'Country Borders (1983)', checked: prefs.borders },
        { id: 'disp-scanlines', label: 'CRT Scanlines', checked: prefs.scanlines },
        { id: 'disp-ontop', label: 'Always on Top', checked: prefs.alwaysOnTop },
        { id: 'disp-fullscreen', label: 'Toggle Full Screen', key: 'f' },
      ],
    },
  ];
}

function buildContextMenuSpec() {
  return [
    { id: 'sim-pause', label: sim?.paused ? 'Resume Simulation' : 'Pause Simulation' },
    { id: 'sim-next', label: 'Next Scenario' },
    { separator: true },
    { id: 'theme-norad', label: 'NORAD Cyan-Blue', checked: prefs.phosphor === 'norad' },
    { id: 'theme-green', label: 'Phosphor Green', checked: prefs.phosphor === 'green' },
    { id: 'theme-amber', label: 'Phosphor Amber', checked: prefs.phosphor === 'amber' },
    { separator: true },
    { id: 'sim-sound', label: 'Sound Effects', checked: prefs.sound },
    { id: 'disp-borders', label: 'Country Borders (1983)', checked: prefs.borders },
    { id: 'disp-scanlines', label: 'CRT Scanlines', checked: prefs.scanlines },
    { id: 'disp-ontop', label: 'Always on Top', checked: prefs.alwaysOnTop },
  ];
}

function syncMenuChecks() {
  if (!hasNative || !window.tiny.menu) return;
  const upd = window.tiny.menu.update;
  if (upd) {
    upd('pace-slow', { checked: prefs.pace === 'slow' }).catch(() => {});
    upd('pace-standard', { checked: prefs.pace === 'standard' }).catch(() => {});
    upd('pace-brisk', { checked: prefs.pace === 'brisk' }).catch(() => {});
    upd('sim-sound', { checked: prefs.sound }).catch(() => {});
    upd('theme-norad', { checked: prefs.phosphor === 'norad' }).catch(() => {});
    upd('theme-green', { checked: prefs.phosphor === 'green' }).catch(() => {});
    upd('theme-amber', { checked: prefs.phosphor === 'amber' }).catch(() => {});
    upd('disp-borders', { checked: prefs.borders }).catch(() => {});
    upd('disp-scanlines', { checked: prefs.scanlines }).catch(() => {});
    upd('disp-ontop', { checked: prefs.alwaysOnTop }).catch(() => {});
  }
  if (window.tiny.menu.setContext) {
    window.tiny.menu.setContext(buildContextMenuSpec()).catch(() => {});
  }
}

function handleCommand(id) {
  if (!sim) return;

  if (id === 'sim-pause') {
    sim.togglePaused();
    syncPauseUI();
    syncMenuChecks();
  } else if (id === 'sim-next') {
    sim.skipToNextScenario();
  } else if (id === 'sim-assess') {
    sim.skipToAssessment();
  } else if (id === 'sim-sound') {
    prefs.sound = !prefs.sound;
    applyPrefsToView();
    persistPrefs();
    if (prefs.sound) audio.play('tick', { vol: 0.4 });
  } else if (id === 'pace-slow' || id === 'pace-standard' || id === 'pace-brisk') {
    prefs.pace = id.replace('pace-', '');
    applyPrefsToView();
    persistPrefs();
  } else if (id === 'theme-norad' || id === 'theme-green' || id === 'theme-amber') {
    prefs.phosphor = id.replace('theme-', '');
    applyPrefsToView();
    persistPrefs();
  } else if (id === 'disp-borders') {
    prefs.borders = !prefs.borders;
    applyPrefsToView();
    persistPrefs();
  } else if (id === 'disp-scanlines') {
    prefs.scanlines = !prefs.scanlines;
    applyPrefsToView();
    persistPrefs();
  } else if (id === 'disp-ontop') {
    prefs.alwaysOnTop = !prefs.alwaysOnTop;
    applyPrefsToView();
    persistPrefs();
  } else if (id === 'disp-fullscreen') {
    if (hasNative && window.tiny.win?.fullscreen) {
      window.tiny.win.fullscreen();
    } else if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }
}

function updateHud() {
  if (!sim) return;

  const phaseLabels = {
    BOOT: 'SYSTEM LOGON',
    BRIEFING: 'TARGET ACQUISITION',
    FIRST_STRIKE: 'OPENING SALVO',
    RETALIATION: 'RETALIATORY EXCHANGE',
    ESCALATION: 'TOTAL ESCALATION',
    ASSESSMENT: 'STRATEGIC ASSESSMENT',
    WIPE: 'CYCLING SCENARIO',
  };

  const scenarioText = sim.phase === 'BOOT' ? 'SYSTEM INITIALIZATION' : sim.scenario.name;
  const clockText = formatClock(sim.simClockSec);
  const gameText = `#${String(sim.gameNumber).padStart(3, '0')}`;
  const phaseText = phaseLabels[sim.phase] || sim.phase;

  const us = sim.stats.US;
  const ussr = sim.stats.USSR;
  const logSig = sim.logs.map((l) => `${l.time}${l.text}`).join('|');

  const sig = [
    scenarioText, sim.defcon, clockText, gameText, phaseText,
    us.launched, us.active, us.hitsReceived, us.megatonsReceived, us.casualtiesM, us.silosAlive,
    ussr.launched, ussr.active, ussr.hitsReceived, ussr.megatonsReceived, ussr.casualtiesM, ussr.silosAlive,
    logSig,
  ].join('~');

  if (sig === lastHudSignature) return;
  lastHudSignature = sig;

  els.scenarioName.textContent = scenarioText;
  els.defconVal.textContent = String(sim.defcon);
  els.defconBox.classList.toggle('critical', sim.defcon <= 2);
  els.simClock.textContent = clockText;
  els.gameNum.textContent = gameText;
  els.phaseTag.textContent = phaseText;

  els.usLaunched.textContent = pad2(us.launched);
  els.usActive.textContent = pad2(us.active);
  els.usHits.textContent = pad2(us.hitsReceived);
  els.usMt.textContent = `${Math.round(us.megatonsReceived)} MT`;
  els.usCas.textContent = `${us.casualtiesM.toFixed(1)}M`;
  els.usSilos.textContent = `${us.silosAlive}/${us.silosTotal}`;

  els.ussrLaunched.textContent = pad2(ussr.launched);
  els.ussrActive.textContent = pad2(ussr.active);
  els.ussrHits.textContent = pad2(ussr.hitsReceived);
  els.ussrMt.textContent = `${Math.round(ussr.megatonsReceived)} MT`;
  els.ussrCas.textContent = `${ussr.casualtiesM.toFixed(1)}M`;
  els.ussrSilos.textContent = `${ussr.silosAlive}/${ussr.silosTotal}`;

  // Rebuild teletype feed cleanly with textContent (no innerHTML)
  const frag = document.createDocumentFragment();
  const visibleLogs = sim.logs.slice(-4);
  for (const entry of visibleLogs) {
    const row = document.createElement('div');
    row.className = 'log-line';

    const timeSpan = document.createElement('span');
    timeSpan.className = 'log-time';
    timeSpan.textContent = entry.time;

    const msgSpan = document.createElement('span');
    msgSpan.className = 'log-msg';
    msgSpan.textContent = entry.text;

    row.append(timeSpan, msgSpan);
    frag.appendChild(row);
  }
  els.logFeed.replaceChildren(frag);
}

function tick(nowMs) {
  rafId = null;
  if (document.hidden || stageSkipped) return;

  if (!lastFrameMs) lastFrameMs = nowMs;
  const dt = Math.min(0.1, Math.max(0, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (sim) {
    sim.update(dt);
    renderer.render(sim, nowMs);
    updateHud();
  }

  rafId = window.requestAnimationFrame(tick);
}

function startLoop() {
  if (rafId !== null || document.hidden || stageSkipped) return;
  lastFrameMs = performance.now();
  rafId = window.requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function wireEvents() {
  const handleResize = () => {
    renderer.resize();
    if (sim) renderer.render(sim, performance.now());
  };
  window.addEventListener('resize', handleResize);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(handleResize).observe(els.stage);
  }

  // Pause rendering when window is hidden or off-screen
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopLoop();
    } else {
      startLoop();
    }
  });

  els.stage.addEventListener('contentvisibilityautostatechange', (ev) => {
    stageSkipped = Boolean(ev.skipped);
    if (stageSkipped) {
      stopLoop();
    } else {
      startLoop();
    }
  });

  els.pauseBtn.addEventListener('click', () => handleCommand('sim-pause'));

  window.addEventListener('keydown', (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.code === 'Space') {
      ev.preventDefault();
      handleCommand('sim-pause');
    } else if (ev.key === 'n' || ev.key === 'N') {
      handleCommand('sim-next');
    } else if (ev.key === 'm' || ev.key === 'M') {
      handleCommand('sim-sound');
    } else if (ev.key === '1') {
      handleCommand('theme-norad');
    } else if (ev.key === '2') {
      handleCommand('theme-green');
    } else if (ev.key === '3') {
      handleCommand('theme-amber');
    } else if (ev.key === 'f' || ev.key === 'F') {
      handleCommand('disp-fullscreen');
    }
  });

  // Respect live OS reduced-motion preference changes
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', (ev) => {
    renderer.reducedMotion = ev.matches;
  });
}

async function bootstrap() {
  let initialGamesRun = 0;

  if (hasNative && window.tiny.api?.call) {
    try {
      const state = await window.tiny.api.call('loadState');
      if (state?.prefs) Object.assign(prefs, state.prefs);
      if (state?.stats?.simulationsRun) initialGamesRun = Number(state.stats.simulationsRun) || 0;
    } catch (_err) {
      // Use defaults if backend state isn't ready
    }
  }

  await audio.init();

  sim = new WoprSimulation({
    audio,
    initialGamesRun,
    onCycleComplete: ({ scenario, megatons }) => {
      if (hasNative && window.tiny.api?.call) {
        window.tiny.api.call('recordSimulation', { scenario, megatons }).catch(() => {});
      }
    },
  });

  if (hasNative && window.tiny.menu) {
    try {
      await window.tiny.menu.set(buildMenuSpec());
      window.tiny.menu.on(handleCommand);
      if (window.tiny.menu.setContext && window.tiny.menu.onContext) {
        await window.tiny.menu.setContext(buildContextMenuSpec());
        window.tiny.menu.onContext(handleCommand);
      }
    } catch (_err) {
      // Continue if menu setup fails
    }
  }

  applyPrefsToView();
  syncPauseUI();
  wireEvents();
  renderer.resize();
  startLoop();
}

bootstrap();
})();
