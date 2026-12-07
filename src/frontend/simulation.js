// WOPR Self-Running Strategic Nuclear War Simulation Engine
// Human-watchable pacing, authentic 1983 WarGames scenarios, MIRV trajectories,
// and continuous unattended cycling.

(() => {
const WOPR = (window.WOPR = window.WOPR || {});
const {
  SITES,
  SCENARIOS,
  US_LAUNCHERS,
  US_TARGETS,
  USSR_LAUNCHERS,
  USSR_TARGETS,
  WEAPON_TYPES,
  MAP_BOUNDS,
} = WOPR;

const PACE_MULTIPLIERS = {
  slow: 0.65,
  standard: 1.0,
  brisk: 1.55,
};

const BOOT_SCRIPT = [
  { at: 0.25, text: 'LOGON: JOSHUA', tone: 'tick' },
  { at: 1.05, text: 'GREETINGS PROFESSOR FALKEN.', tone: 'tick' },
  { at: 1.95, text: 'SHALL WE PLAY A GAME?', tone: 'tick' },
  { at: 2.85, text: '> GLOBAL THERMONUCLEAR WAR', tone: 'tick' },
  { at: 3.65, text: 'A FINE CHOICE. LOADING NORAD STRATEGIC DISPLAY...', tone: 'defcon' },
];

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffle(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function projectLonLat(lon, lat) {
  const nx = (lon - MAP_BOUNDS.minLon) / (MAP_BOUNDS.maxLon - MAP_BOUNDS.minLon);
  const ny = (MAP_BOUNDS.maxLat - lat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat);
  return { x: nx, y: ny };
}

function evalQuadratic(p0, p1, p2, t) {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  };
}

class WoprSimulation {
  constructor({ audio, onCycleComplete, initialGamesRun = 0 }) {
    this.audio = audio;
    this.onCycleComplete = onCycleComplete;
    this.totalSimulationsRun = initialGamesRun;

    this.paused = false;
    this.pace = 'standard';

    // Scenario deck: always start with one of the iconic opening scenarios, then shuffle the rest
    this.scenarioQueue = this.buildScenarioQueue(true);
    this.scenarioIndex = 0;

    // Boot sequence runs once on startup
    this.phase = 'BOOT';
    this.phaseTime = 0;
    this.bootShownLines = 0;
    this.bootLines = [];

    // Active war state
    this.scenario = SCENARIOS[0];
    this.gameNumber = initialGamesRun + 1;
    this.defcon = 5;
    this.simClockSec = 0; // Accelerated tactical minutes/seconds shown on HUD
    this.radarAngle = 0;

    this.missiles = [];
    this.impacts = [];
    this.siteState = {};
    this.logs = [];
    this.trackSeq = 1;

    this.spawnTimer = 0;
    this.plannedLaunches = [];
    this.wipeProgress = 0;
    this.showStrangeGame = false;
    this.assessmentLogged = false;

    this.stats = this.createEmptyStats();
  }

  buildScenarioQueue(firstRun = false) {
    if (firstRun) {
      const iconic = SCENARIOS.slice(0, 3);
      const rest = shuffle(SCENARIOS.slice(3));
      return [...iconic, ...rest];
    }
    return shuffle(SCENARIOS);
  }

  createEmptyStats() {
    return {
      US: { launched: 0, active: 0, hitsReceived: 0, megatonsReceived: 0, casualtiesM: 0, silosTotal: 14, silosAlive: 14 },
      USSR: { launched: 0, active: 0, hitsReceived: 0, megatonsReceived: 0, casualtiesM: 0, silosTotal: 14, silosAlive: 14 },
    };
  }

  setPace(pace) {
    if (PACE_MULTIPLIERS[pace]) {
      this.pace = pace;
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  togglePaused() {
    this.paused = !this.paused;
    return this.paused;
  }

  skipToNextScenario() {
    this.beginNextScenario();
  }

  skipToAssessment() {
    if (this.phase === 'BOOT') {
      this.beginNextScenario();
      return;
    }
    if (this.phase !== 'ASSESSMENT' && this.phase !== 'WIPE') {
      // Complete active missiles instantly so the board looks authentic
      for (const m of this.missiles) {
        if (!m.done) {
          m.progress = 1;
          this.handleMissileImpact(m, true);
        }
      }
      this.enterAssessment();
    }
  }

  addLog(message) {
    const mins = String(Math.floor(this.simClockSec / 60)).padStart(2, '0');
    const secs = String(Math.floor(this.simClockSec % 60)).padStart(2, '0');
    this.logs.push({ time: `T+${mins}:${secs}`, text: message });
    if (this.logs.length > 6) {
      this.logs.shift();
    }
  }

  beginNextScenario() {
    if (this.scenarioIndex >= this.scenarioQueue.length) {
      this.scenarioQueue = this.buildScenarioQueue(false);
      this.scenarioIndex = 0;
    }
    this.scenario = this.scenarioQueue[this.scenarioIndex++];
    this.gameNumber = this.totalSimulationsRun + 1;

    this.phase = 'BRIEFING';
    this.phaseTime = 0;
    this.defcon = 5;
    this.simClockSec = 0;
    this.missiles = [];
    this.impacts = [];
    this.logs = [];
    this.trackSeq = 1;
    this.wipeProgress = 0;
    this.assessmentLogged = false;
    this.showStrangeGame = (this.gameNumber % 4 === 0);
    this.stats = this.createEmptyStats();

    this.siteState = {};
    for (const id of Object.keys(SITES)) {
      this.siteState[id] = {
        hits: 0,
        activeLaunch: 0,
        locked: 0,
      };
    }

    // Pre-mark opening sources & targets for briefing blink
    for (const id of this.scenario.openingSources) {
      if (this.siteState[id]) this.siteState[id].activeLaunch = 1;
    }
    for (const id of this.scenario.openingTargets) {
      if (this.siteState[id]) this.siteState[id].locked = 1;
    }

    const initLabel = this.scenario.initiator === 'US' ? 'UNITED STATES / NATO' : 'USSR / WARSAW PACT';
    this.addLog(`SCENARIO #${String(this.gameNumber).padStart(3, '0')}: ${this.scenario.name}`);
    this.addLog(`INITIATING FORCE: ${initLabel}`);
    this.addLog('WOPR COMPUTING BALLISTIC CORRIDORS...');
    this.audio.play('tick', { vol: 0.45 });
  }

  schedulePhaseLaunches(phaseName) {
    this.plannedLaunches = [];
    const sc = this.scenario;
    const initiator = sc.initiator;
    const defender = initiator === 'US' ? 'USSR' : 'US';
    const intensity = sc.intensity || 1.0;

    if (phaseName === 'FIRST_STRIKE') {
      const count = Math.round(11 * intensity);
      let t = 0.4;
      for (let i = 0; i < count; i++) {
        const fromId = sc.openingSources[i % sc.openingSources.length];
        const toId = sc.openingTargets[i % sc.openingTargets.length];
        this.plannedLaunches.push({
          at: t,
          side: initiator,
          fromId,
          toId,
          mirv: i % 3 === 1,
        });
        t += randRange(0.75, 1.15);
      }
    } else if (phaseName === 'RETALIATION') {
      const count = Math.round(15 * intensity);
      let t = 0.35;
      for (let i = 0; i < count; i++) {
        // Primarily defender retaliating, with occasional follow-up from initiator
        const isDefender = i % 4 !== 3;
        const side = isDefender ? defender : initiator;
        const srcPool = isDefender ? sc.retaliationSources : sc.openingSources;
        const tgtPool = isDefender ? sc.retaliationTargets : sc.openingTargets;
        const fromId = pickRandom(srcPool);
        const toId = tgtPool[i % tgtPool.length];
        this.plannedLaunches.push({
          at: t,
          side,
          fromId,
          toId,
          mirv: i % 3 === 0,
        });
        t += randRange(0.68, 1.02);
      }
    } else if (phaseName === 'ESCALATION') {
      const count = Math.round(16 * intensity);
      let t = 0.25;
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? 'US' : 'USSR';
        const srcPool = side === 'US' ? US_LAUNCHERS : USSR_LAUNCHERS;
        const tgtPool = side === 'US' ? USSR_TARGETS : US_TARGETS;
        const fromId = pickRandom(srcPool);
        const toId = pickRandom(tgtPool);
        this.plannedLaunches.push({
          at: t,
          side,
          fromId,
          toId,
          mirv: i % 2 === 0,
        });
        t += randRange(0.45, 0.68);
      }
    }
  }

  launchMissile({ side, fromId, toId, mirv = false, isMirvChild = false, startPoint = null }) {
    const fromSite = SITES[fromId];
    const toSite = SITES[toId];
    if (!fromSite || !toSite || fromId === toId) return;

    const p0 = startPoint || projectLonLat(fromSite.lon, fromSite.lat);
    const p2 = projectLonLat(toSite.lon, toSite.lat);

    const dx = p2.x - p0.x;
    const dy = p2.y - p0.y;
    const dist = Math.hypot(dx, dy);

    // Classic WarGames sweeping polar/ballistic arc curving northward
    const baseLift = isMirvChild
      ? Math.max(0.025, dist * 0.28)
      : Math.min(0.34, Math.max(0.09, dist * 0.44 + 0.05));
    const jitterY = randRange(-0.025, 0.035);
    const jitterX = randRange(-0.02, 0.02);

    const midX = (p0.x + p2.x) * 0.5 + jitterX;
    const midY = Math.max(0.025, Math.min(p0.y, p2.y) - baseLift + jitterY);
    const p1 = { x: midX, y: midY };

    const duration = isMirvChild
      ? randRange(1.45, 2.0)
      : Math.min(7.4, Math.max(4.4, 3.8 + dist * 4.8 + randRange(-0.4, 0.5)));

    const weaponList = WEAPON_TYPES[side]?.[fromSite.kind] || ['ICBM'];
    const weapon = pickRandom(weaponList);
    const yieldMt = isMirvChild
      ? Number(randRange(0.35, 0.85).toFixed(2))
      : Number(randRange(1.2, 5.5).toFixed(1));

    const prefix = fromSite.kind === 'sub' ? 'SLBM' : isMirvChild ? 'RV' : 'ICBM';
    const tag = `${prefix}-${String(this.trackSeq++).padStart(2, '0')}`;

    const missile = {
      id: tag,
      side,
      fromId,
      toId,
      fromName: fromSite.name,
      toName: toSite.name,
      weapon,
      yieldMt,
      p0,
      p1,
      p2,
      progress: 0,
      duration,
      done: false,
      impactedAt: 0,
      mirv: mirv && !isMirvChild && dist > 0.18,
      mirvSplitDone: false,
      isMirvChild,
    };

    this.missiles.push(missile);
    this.stats[side].launched += 1;

    if (this.siteState[fromId]) {
      this.siteState[fromId].activeLaunch = 1.0;
    }
    if (this.siteState[toId]) {
      this.siteState[toId].locked = 1.0;
    }

    const pan = Math.max(-0.85, Math.min(0.85, (p0.x - 0.5) * 1.6));
    if (isMirvChild) {
      this.audio.play('mirv', { vol: 0.28, pan, rate: randRange(0.95, 1.15), minGapMs: 90 });
    } else {
      this.audio.play('launch', { vol: 0.34, pan, rate: side === 'US' ? 1.05 : 0.88, minGapMs: 120 });
      if (this.missiles.length % 2 === 1 || this.phase === 'FIRST_STRIKE') {
        this.addLog(`LAUNCH ${tag}: ${fromSite.code} -> ${toSite.name} (${weapon})`);
      }
    }
  }

  splitMirv(parent) {
    parent.mirvSplitDone = true;
    const pos = evalQuadratic(parent.p0, parent.p1, parent.p2, parent.progress);
    const targetPool = parent.side === 'US' ? USSR_TARGETS : US_TARGETS;
    const primary = SITES[parent.toId];
    if (!primary) return;

    // Pick 2 nearby secondary targets within geographic theater
    const candidates = targetPool
      .filter((id) => id !== parent.toId && SITES[id])
      .map((id) => ({
        id,
        d: Math.hypot(SITES[id].lon - primary.lon, SITES[id].lat - primary.lat),
      }))
      .filter((c) => c.d > 2 && c.d < 34)
      .sort((a, b) => a.d - b.d);

    const chosen = candidates.slice(0, 2);
    for (const c of chosen) {
      this.launchMissile({
        side: parent.side,
        fromId: parent.fromId,
        toId: c.id,
        mirv: false,
        isMirvChild: true,
        startPoint: pos,
      });
    }
  }

  handleMissileImpact(missile, silent = false) {
    if (missile.done) return;
    missile.done = true;
    missile.progress = 1;
    missile.impactedAt = this.simClockSec;

    const targetSite = SITES[missile.toId];
    const targetSide = missile.side === 'US' ? 'USSR' : 'US';
    const state = this.siteState[missile.toId];

    const firstHit = state ? state.hits === 0 : true;
    if (state) {
      state.hits += 1;
    }

    const s = this.stats[targetSide];
    s.hitsReceived += 1;
    s.megatonsReceived = Number((s.megatonsReceived + missile.yieldMt).toFixed(1));

    // Calculate realistic diminishing casualties per repeated hit on same city
    const basePop = targetSite ? targetSite.pop : 1.0;
    const hitFraction = firstHit ? randRange(0.42, 0.72) : randRange(0.08, 0.18);
    const addedCas = Math.max(0.15, basePop * hitFraction + missile.yieldMt * 0.25);
    s.casualtiesM = Math.min(245, Number((s.casualtiesM + addedCas).toFixed(1)));

    if (firstHit && targetSite && (targetSite.kind === 'silo' || targetSite.kind === 'hq')) {
      s.silosAlive = Math.max(0, s.silosAlive - 1);
    }

    this.impacts.push({
      x: missile.p2.x,
      y: missile.p2.y,
      side: missile.side,
      yieldMt: missile.yieldMt,
      siteName: missile.toName,
      code: targetSite ? targetSite.code : 'TGT',
      age: 0,
      maxRingRadius: Math.min(46, 18 + missile.yieldMt * 4.2),
    });

    if (!silent) {
      const pan = Math.max(-0.85, Math.min(0.85, (missile.p2.x - 0.5) * 1.6));
      this.audio.play('impact', { vol: 0.45, pan, rate: randRange(0.85, 1.12), minGapMs: 140 });
      this.addLog(`IMPACT: ${missile.toName} // ${missile.yieldMt.toFixed(1)} MT DETONATION`);
    }
  }

  enterPhase(phaseName) {
    this.phase = phaseName;
    this.phaseTime = 0;

    if (phaseName === 'FIRST_STRIKE') {
      this.defcon = 2;
      this.audio.play('defcon', { vol: 0.45 });
      this.addLog('DEFCON 2 — EARLY WARNING: STRATEGIC LAUNCH DETECTED');
      this.schedulePhaseLaunches('FIRST_STRIKE');
    } else if (phaseName === 'RETALIATION') {
      this.defcon = 1;
      this.audio.play('defcon', { vol: 0.52 });
      this.addLog('DEFCON 1 — FULL RETALIATORY STRIKE AUTHORIZED');
      this.schedulePhaseLaunches('RETALIATION');
    } else if (phaseName === 'ESCALATION') {
      this.defcon = 1;
      this.addLog('STRATEGIC ESCALATION — RESERVE ICBMS & SSBNS COMMITTED');
      this.schedulePhaseLaunches('ESCALATION');
    } else if (phaseName === 'WIPE') {
      this.wipeProgress = 0;
      this.audio.play('tick', { vol: 0.4 });
    }
  }

  enterAssessment() {
    this.phase = 'ASSESSMENT';
    this.phaseTime = 0;
    this.defcon = 1;

    if (!this.assessmentLogged) {
      this.assessmentLogged = true;
      this.totalSimulationsRun += 1;
      const totalMt = Math.round(this.stats.US.megatonsReceived + this.stats.USSR.megatonsReceived);
      this.addLog('SIMULATION COMPLETE — COMPUTING STRATEGIC OUTCOME');
      this.addLog('RESULT: WINNER NONE // MUTUAL ANNIHILATION');
      this.audio.play('outcome', { vol: 0.5 });

      if (typeof this.onCycleComplete === 'function') {
        this.onCycleComplete({
          scenario: this.scenario.name,
          megatons: totalMt,
        });
      }
    }
  }

  getAssessmentSummary() {
    const usCas = this.stats.US.casualtiesM;
    const ussrCas = this.stats.USSR.casualtiesM;
    const usSurv = Math.max(0.1, Number((Math.max(0, 100 - (usCas / 155) * 99)).toFixed(1)));
    const ussrSurv = Math.max(0.1, Number((Math.max(0, 100 - (ussrCas / 165) * 99)).toFixed(1)));
    const totalMt = Math.round(this.stats.US.megatonsReceived + this.stats.USSR.megatonsReceived);
    const totalCas = Number((usCas + ussrCas).toFixed(1));
    return {
      scenario: this.scenario.name,
      gameNumber: this.gameNumber,
      winner: 'NONE',
      usSurvivability: `${usSurv.toFixed(1)}%`,
      ussrSurvivability: `${ussrSurv.toFixed(1)}%`,
      totalMegatons: totalMt,
      totalCasualtiesM: totalCas,
      showStrangeGame: this.showStrangeGame && this.phaseTime > 4.2,
    };
  }

  update(rawDt) {
    if (this.paused) return;

    const dt = Math.min(rawDt, 0.1) * (PACE_MULTIPLIERS[this.pace] || 1.0);
    this.phaseTime += dt;
    this.radarAngle = (this.radarAngle + dt * 0.72) % (Math.PI * 2);

    // Boot phase (plays once when app launches)
    if (this.phase === 'BOOT') {
      while (
        this.bootShownLines < BOOT_SCRIPT.length &&
        this.phaseTime >= BOOT_SCRIPT[this.bootShownLines].at
      ) {
        const entry = BOOT_SCRIPT[this.bootShownLines++];
        this.bootLines.push(entry.text);
        this.audio.play(entry.tone, { vol: 0.35 });
      }
      if (this.phaseTime >= 5.1) {
        this.beginNextScenario();
      }
      return;
    }

    // Advance tactical clock (1 real sec ~ 42 tactical seconds during war)
    if (this.phase !== 'ASSESSMENT' && this.phase !== 'WIPE') {
      this.simClockSec += dt * 42;
    }

    // Decay site glow timers
    for (const id of Object.keys(this.siteState)) {
      const st = this.siteState[id];
      if (st.activeLaunch > 0) st.activeLaunch = Math.max(0, st.activeLaunch - dt * 0.45);
      if (st.locked > 0) st.locked = Math.max(0, st.locked - dt * 0.25);
    }

    // Update impact shockwaves
    for (const imp of this.impacts) {
      imp.age += dt;
    }

    // Dispatch scheduled launches for current phase
    while (this.plannedLaunches.length > 0 && this.phaseTime >= this.plannedLaunches[0].at) {
      const next = this.plannedLaunches.shift();
      this.launchMissile(next);
    }

    // Advance missiles
    let activeUS = 0;
    let activeUSSR = 0;
    for (const m of this.missiles) {
      if (m.done) continue;
      m.progress += dt / m.duration;
      if (m.mirv && !m.mirvSplitDone && m.progress >= 0.72) {
        this.splitMirv(m);
      }
      if (m.progress >= 1) {
        this.handleMissileImpact(m, false);
      } else if (m.side === 'US') {
        activeUS += 1;
      } else {
        activeUSSR += 1;
      }
    }
    this.stats.US.active = activeUS;
    this.stats.USSR.active = activeUSSR;

    // Phase state machine transitions
    if (this.phase === 'BRIEFING') {
      if (this.phaseTime > 1.4 && this.defcon === 5) {
        this.defcon = 4;
        this.addLog('DEFCON 4 — INCREASED INTELLIGENCE WATCH');
        this.audio.play('tick', { vol: 0.35 });
      }
      if (this.phaseTime > 2.8 && this.defcon === 4) {
        this.defcon = 3;
        this.addLog('DEFCON 3 — STRATEGIC AIR COMMAND ALERT');
        this.audio.play('tick', { vol: 0.4 });
      }
      if (this.phaseTime >= 4.2) {
        this.enterPhase('FIRST_STRIKE');
      }
    } else if (this.phase === 'FIRST_STRIKE') {
      if (this.phaseTime > 5.0 && this.defcon === 2) {
        this.defcon = 1;
        this.addLog('DEFCON 1 — MAXIMUM READINESS // COCKED PISTOL');
        this.audio.play('defcon', { vol: 0.5 });
      }
      if (this.phaseTime >= 12.5) {
        this.enterPhase('RETALIATION');
      }
    } else if (this.phase === 'RETALIATION') {
      if (this.phaseTime >= 14.5) {
        this.enterPhase('ESCALATION');
      }
    } else if (this.phase === 'ESCALATION') {
      const remainingActive = activeUS + activeUSSR;
      if (this.plannedLaunches.length === 0 && (remainingActive === 0 || this.phaseTime >= 16.5)) {
        // Settle any straggling warheads cleanly
        for (const m of this.missiles) {
          if (!m.done) this.handleMissileImpact(m, true);
        }
        this.enterAssessment();
      }
    } else if (this.phase === 'ASSESSMENT') {
      const holdDuration = this.showStrangeGame ? 11.2 : 8.2;
      if (this.phaseTime >= holdDuration) {
        this.enterPhase('WIPE');
      }
    } else if (this.phase === 'WIPE') {
      this.wipeProgress = Math.min(1, this.phaseTime / 1.25);
      if (this.wipeProgress >= 1) {
        this.beginNextScenario();
      }
    }
  }
}

Object.assign(WOPR, {
  PACE_MULTIPLIERS,
  projectLonLat,
  evalQuadratic,
  WoprSimulation,
});
})();
