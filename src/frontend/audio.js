// 1983 WOPR / NORAD Synthesized Audio Engine
// Generates authentic retro monochrome-terminal PCM WAV buffers in memory
// and plays them through tiny.audio.sampler (with Web Audio fallback).

(() => {
const WOPR = (window.WOPR = window.WOPR || {});

const SAMPLE_RATE = 22050;

function encodeWav(samples) {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

function synthLaunch() {
  // Classic 1983 dual-tone telemetry rising chirp
  const dur = 0.14;
  const n = Math.floor(SAMPLE_RATE * dur);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const p = i / n;
    const freq = p < 0.45 ? 880 : 1320;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = Math.sin(Math.PI * p) * (1 - p * 0.35);
    const wave = Math.sin(phase) * 0.7 + Math.sin(phase * 3) * 0.15;
    out[i] = wave * env * 0.35;
  }
  return encodeWav(out);
}

function synthMirv() {
  // Crisp high telemetry split ping
  const dur = 0.11;
  const n = Math.floor(SAMPLE_RATE * dur);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const freq = 1560 + p * 440;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = Math.pow(1 - p, 1.5);
    out[i] = Math.sin(phase) * env * 0.25;
  }
  return encodeWav(out);
}

function synthImpact() {
  // Muffled 1980s CRT electronic impact thump + soft filtered static
  const dur = 0.32;
  const n = Math.floor(SAMPLE_RATE * dur);
  const out = new Float32Array(n);
  let phase = 0;
  let lp = 0;
  let seed = 19830603;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const freq = 135 * Math.pow(0.32, p);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const noise = rand();
    lp += 0.14 * (noise - lp);
    const env = Math.pow(1 - p, 2.2);
    const attack = Math.min(1, i / (SAMPLE_RATE * 0.006));
    out[i] = (Math.sin(phase) * 0.55 + lp * 0.65) * env * attack * 0.52;
  }
  return encodeWav(out);
}

function synthTick() {
  // Subtle terminal teletype / relay click
  const dur = 0.035;
  const n = Math.floor(SAMPLE_RATE * dur);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const env = Math.pow(1 - p, 3);
    out[i] = Math.sin((2 * Math.PI * 1040 * i) / SAMPLE_RATE) * env * 0.22;
  }
  return encodeWav(out);
}

function synthDefcon() {
  // Ominous low two-step NORAD readiness tone
  const dur = 0.42;
  const n = Math.floor(SAMPLE_RATE * dur);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const step = p < 0.5 ? 520 : 415;
    phase += (2 * Math.PI * step) / SAMPLE_RATE;
    const localP = p < 0.5 ? p * 2 : (p - 0.5) * 2;
    const env = Math.min(1, localP * 14) * Math.pow(1 - localP, 0.7);
    const wave = Math.sin(phase) * 0.75 + Math.sin(phase * 2) * 0.12;
    out[i] = wave * env * 0.34;
  }
  return encodeWav(out);
}

function synthOutcome() {
  // Somber 3-note descending WOPR assessment cadence ("WINNER: NONE")
  const dur = 0.78;
  const n = Math.floor(SAMPLE_RATE * dur);
  const out = new Float32Array(n);
  const freqs = [440, 349.23, 261.63];
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const idx = Math.min(2, Math.floor(p * 3));
    const localP = (p * 3) - idx;
    phase += (2 * Math.PI * freqs[idx]) / SAMPLE_RATE;
    const env = Math.min(1, localP * 16) * Math.pow(1 - localP, 0.9);
    out[i] = Math.sin(phase) * env * 0.32;
  }
  return encodeWav(out);
}

class WoprAudio {
  constructor() {
    this.enabled = false;
    this.ready = false;
    this.useSampler = false;
    this.ctx = null;
    this.buffers = new Map();
    this.lastPlayed = new Map();
  }

  async init() {
    if (this.ready) return;
    const bank = {
      launch: synthLaunch(),
      mirv: synthMirv(),
      impact: synthImpact(),
      tick: synthTick(),
      defcon: synthDefcon(),
      outcome: synthOutcome(),
    };

    if (typeof window !== 'undefined' && window.tiny?.audio?.sampler) {
      try {
        const sampler = window.tiny.audio.sampler;
        for (const [name, bytes] of Object.entries(bank)) {
          await sampler.load(name, bytes);
        }
        await sampler.master(0.55);
        this.useSampler = true;
        this.ready = true;
        return;
      } catch (_err) {
        // Fall back to Web Audio if sampler init fails
      }
    }

    this.rawBank = bank;
    this.ready = true;
  }

  setEnabled(value) {
    this.enabled = Boolean(value);
    if (!this.enabled && this.useSampler && window.tiny?.audio?.sampler) {
      window.tiny.audio.sampler.stopAll().catch(() => {});
    }
  }

  play(name, { vol = 0.5, pan = 0, rate = 1, minGapMs = 70 } = {}) {
    if (!this.enabled || !this.ready || document.hidden) return;
    const now = performance.now();
    const prev = this.lastPlayed.get(name) || 0;
    if (now - prev < minGapMs) return;
    this.lastPlayed.set(name, now);

    if (this.useSampler && window.tiny?.audio?.sampler) {
      window.tiny.audio.sampler.play(name, { vol, pan, rate }).catch(() => {});
      return;
    }

    // Web Audio fallback (only if running outside native launcher)
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      const raw = this.rawBank?.[name];
      if (!raw) return;
      const playBuf = (decoded) => {
        const src = this.ctx.createBufferSource();
        src.buffer = decoded;
        src.playbackRate.value = rate;
        const gain = this.ctx.createGain();
        gain.gain.value = vol * 0.55;
        src.connect(gain);
        gain.connect(this.ctx.destination);
        src.start();
      };
      if (this.buffers.has(name)) {
        playBuf(this.buffers.get(name));
      } else {
        const copy = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
        this.ctx.decodeAudioData(copy).then((decoded) => {
          this.buffers.set(name, decoded);
          playBuf(decoded);
        }).catch(() => {});
      }
    } catch (_err) {
      // Ignore audio errors
    }
  }
}

WOPR.WoprAudio = WoprAudio;
})();
