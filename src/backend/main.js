// WOPR Desktop Backend
// Persists simulation statistics and display preferences locally.

const DEFAULT_PREFS = {
  phosphor: 'norad', // 'norad' | 'green' | 'amber'
  pace: 'standard',  // 'slow' | 'standard' | 'brisk'
  sound: false,
  scanlines: true,
  borders: true,
  alwaysOnTop: false,
};

const DEFAULT_STATS = {
  simulationsRun: 0,
  totalMegatons: 0,
  lastScenario: '',
};

export const api = {
  async loadState(_params, app) {
    const savedPrefs = await app.store.get('prefs');
    const savedStats = await app.store.get('stats');
    return {
      prefs: { ...DEFAULT_PREFS, ...(savedPrefs && typeof savedPrefs === 'object' ? savedPrefs : {}) },
      stats: { ...DEFAULT_STATS, ...(savedStats && typeof savedStats === 'object' ? savedStats : {}) },
    };
  },

  async savePrefs(prefs, app) {
    const current = (await app.store.get('prefs')) || {};
    const merged = { ...DEFAULT_PREFS, ...current, ...prefs };
    await app.store.set('prefs', merged);
    return merged;
  },

  async recordSimulation({ scenario, megatons }, app) {
    const current = (await app.store.get('stats')) || { ...DEFAULT_STATS };
    const next = {
      simulationsRun: (Number(current.simulationsRun) || 0) + 1,
      totalMegatons: Math.round((Number(current.totalMegatons) || 0) + (Number(megatons) || 0)),
      lastScenario: String(scenario || ''),
    };
    await app.store.set('stats', next);
    return next;
  },
};

export function init(app) {
  app.win.setMinSize(820, 540);
}
