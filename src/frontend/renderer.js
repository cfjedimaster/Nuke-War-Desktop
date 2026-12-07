// 1983 NORAD / WOPR Monochrome Vector CRT Canvas Renderer

(() => {
const WOPR = (window.WOPR = window.WOPR || {});
const {
  LAND_FILLS,
  LAND_COASTS,
  COUNTRY_BORDERS,
  STRATEGIC_LINES,
  SITES,
  MAP_BOUNDS,
  projectLonLat,
  evalQuadratic,
} = WOPR;

const PHOSPHOR_THEMES = {
  norad: {
    name: 'NORAD CYAN-BLUE',
    bg: '#020810',
    hot: '#e2feff',
    primary: '#5ceeff',
    mid: '#2ca9c4',
    dim: '#165264',
    ghost: '#0b2a36',
    glow: 'rgba(92, 238, 255, 0.55)',
    rgb: '92, 238, 255',
  },
  green: {
    name: 'P31 PHOSPHOR GREEN',
    bg: '#020b05',
    hot: '#e4ffeb',
    primary: '#4dff7d',
    mid: '#24a84c',
    dim: '#125426',
    ghost: '#082913',
    glow: 'rgba(77, 255, 125, 0.52)',
    rgb: '77, 255, 125',
  },
  amber: {
    name: 'P3 PHOSPHOR AMBER',
    bg: '#0d0702',
    hot: '#fff2d6',
    primary: '#ffba3b',
    mid: '#b87a1a',
    dim: '#5e3b0a',
    ghost: '#2e1c04',
    glow: 'rgba(255, 186, 59, 0.52)',
    rgb: '255, 186, 59',
  },
};

const PERMANENT_LABELS = new Set([
  'cheyenne', 'washington', 'newyork', 'losangeles', 'seattle', 'honolulu',
  'london', 'paris', 'moscow', 'leningrad', 'murmansk', 'novosibirsk',
  'vladivostok', 'beijing', 'tokyo', 'havana', 'tehran',
]);

class WoprRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.themeKey = 'norad';
    this.theme = PHOSPHOR_THEMES.norad;
    this.showBorders = true;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.width = 960;
    this.height = 540;
    this.dpr = 1;
    this.mapRect = { x: 0, y: 0, w: 960, h: 540 };
    this.mapCache = document.createElement('canvas');
    this.mapCacheDirty = true;
    this.resize();
  }

  setTheme(key) {
    if (PHOSPHOR_THEMES[key] && this.themeKey !== key) {
      this.themeKey = key;
      this.theme = PHOSPHOR_THEMES[key];
      this.mapCacheDirty = true;
    }
  }

  setShowBorders(value) {
    const next = Boolean(value);
    if (this.showBorders !== next) {
      this.showBorders = next;
      this.mapCacheDirty = true;
    }
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (this.width !== w || this.height !== h || this.dpr !== dpr) {
      this.width = w;
      this.height = h;
      this.dpr = dpr;
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
      this.mapCache.width = this.canvas.width;
      this.mapCache.height = this.canvas.height;
      this.mapCacheDirty = true;
    }

    const padX = 38;
    const padTop = 18;
    const padBottom = 26;
    const availW = Math.max(120, w - padX * 2);
    const availH = Math.max(100, h - padTop - padBottom);

    // Preserve authentic geographic proportions (~2.15:1) regardless of window aspect ratio
    const targetAspect = 2.15;
    let mapW = availW;
    let mapH = mapW / targetAspect;
    if (mapH > availH) {
      mapH = availH;
      mapW = mapH * targetAspect;
    }

    const nextRect = {
      x: Math.round(padX + (availW - mapW) / 2),
      y: Math.round(padTop + (availH - mapH) / 2),
      w: Math.round(mapW),
      h: Math.round(mapH),
    };
    if (
      nextRect.x !== this.mapRect.x ||
      nextRect.y !== this.mapRect.y ||
      nextRect.w !== this.mapRect.w ||
      nextRect.h !== this.mapRect.h
    ) {
      this.mapRect = nextRect;
      this.mapCacheDirty = true;
    }
  }

  ensureMapCache() {
    if (!this.mapCacheDirty) return;
    this.mapCacheDirty = false;
    const cctx = this.mapCache.getContext('2d', { alpha: false });
    cctx.save();
    cctx.scale(this.dpr, this.dpr);
    cctx.fillStyle = this.theme.bg;
    cctx.fillRect(0, 0, this.width, this.height);
    this.drawGridAndFrame(cctx);
    this.drawCoastlinesAndBorders(cctx);
    this.drawStrategicLines(cctx);
    cctx.restore();
  }

  toScreen(normPt) {
    return {
      x: this.mapRect.x + normPt.x * this.mapRect.w,
      y: this.mapRect.y + normPt.y * this.mapRect.h,
    };
  }

  lonLatToScreen(lon, lat) {
    return this.toScreen(projectLonLat(lon, lat));
  }

  render(sim, nowMs) {
    const ctx = this.ctx;
    const t = this.theme;
    const w = this.width;
    const h = this.height;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    if (sim.phase === 'BOOT') {
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);
      this.drawBootScreen(ctx, sim, nowMs);
      ctx.restore();
      return;
    }

    // Blit pre-rendered static map layer (grid, coastlines, 1983 borders, DEW line)
    this.ensureMapCache();
    ctx.drawImage(this.mapCache, 0, 0, w, h);

    this.labelBoxes = [];
    this.drawRadarSweeps(ctx, sim);
    this.drawSites(ctx, sim, nowMs);

    // Clip trajectory & impact layer during CRT wipe transition
    ctx.save();
    if (sim.phase === 'WIPE') {
      const wipeY = this.mapRect.y + sim.wipeProgress * this.mapRect.h;
      ctx.beginPath();
      ctx.rect(0, wipeY, w, h - wipeY);
      ctx.clip();
    }

    this.drawMissiles(ctx, sim);
    this.drawImpacts(ctx, sim, nowMs);
    ctx.restore();

    // Draw CRT wipe beam bar
    if (sim.phase === 'WIPE') {
      const wipeY = this.mapRect.y + sim.wipeProgress * this.mapRect.h;
      ctx.save();
      ctx.strokeStyle = t.hot;
      ctx.lineWidth = 2;
      ctx.shadowColor = t.glow;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(this.mapRect.x, wipeY);
      ctx.lineTo(this.mapRect.x + this.mapRect.w, wipeY);
      ctx.stroke();
      ctx.restore();
    }

    this.drawMapLegend(ctx);

    if (sim.phase === 'ASSESSMENT') {
      this.drawAssessmentOverlay(ctx, sim, nowMs);
    }

    ctx.restore();
  }

  drawBootScreen(ctx, sim, nowMs) {
    const t = this.theme;
    const w = this.width;
    const h = this.height;

    // Outer CRT vector frame
    ctx.strokeStyle = t.dim;
    ctx.lineWidth = 1;
    ctx.strokeRect(24, 20, w - 48, h - 40);

    ctx.font = '13px "SF Mono", Menlo, Monaco, "Courier New", monospace';
    ctx.fillStyle = t.mid;
    ctx.fillText('NORAD // CHEYENNE MOUNTAIN COMPLEX — WOPR MAINFRAME', 48, 56);
    ctx.strokeStyle = t.dim;
    ctx.beginPath();
    ctx.moveTo(48, 68);
    ctx.lineTo(w - 48, 68);
    ctx.stroke();

    ctx.font = '18px "SF Mono", Menlo, Monaco, "Courier New", monospace';
    ctx.fillStyle = t.primary;
    ctx.shadowColor = t.glow;
    ctx.shadowBlur = 8;

    let y = 124;
    for (const line of sim.bootLines) {
      ctx.fillText(line, 56, y);
      y += 38;
    }

    // Classic blinking block cursor (<= 1.6 Hz, WCAG safe)
    const blinkOn = Math.floor(nowMs / 480) % 2 === 0;
    if (blinkOn) {
      ctx.fillStyle = t.hot;
      ctx.fillRect(56, y - 16, 11, 20);
    }
    ctx.shadowBlur = 0;
  }

  drawGridAndFrame(ctx) {
    const t = this.theme;
    const r = this.mapRect;

    // Outer tactical frame
    ctx.strokeStyle = t.dim;
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x, r.y, r.w, r.h);

    // Subtle corner brackets
    const b = 10;
    ctx.strokeStyle = t.primary;
    ctx.lineWidth = 1.5;
    const corners = [
      [r.x, r.y, 1, 1],
      [r.x + r.w, r.y, -1, 1],
      [r.x, r.y + r.h, 1, -1],
      [r.x + r.w, r.y + r.h, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + dy * b);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + dx * b, cy);
      ctx.stroke();
    }

    // Lat/Lon graticule hairlines
    ctx.strokeStyle = t.ghost;
    ctx.lineWidth = 1;
    ctx.font = '9px "SF Mono", Menlo, Monaco, "Courier New", monospace';
    ctx.fillStyle = t.dim;

    for (let lon = -150; lon <= 180; lon += 30) {
      const pt = this.lonLatToScreen(lon, 0);
      ctx.beginPath();
      ctx.moveTo(pt.x, r.y);
      ctx.lineTo(pt.x, r.y + r.h);
      ctx.stroke();

      const label = lon === 0 ? '000' : lon < 0 ? `${Math.abs(lon)}W` : `${lon}E`;
      ctx.fillText(label, pt.x - 10, r.y + r.h + 13);
    }

    for (let lat = -30; lat <= 60; lat += 30) {
      const pt = this.lonLatToScreen(MAP_BOUNDS.minLon, lat);
      ctx.beginPath();
      ctx.moveTo(r.x, pt.y);
      ctx.lineTo(r.x + r.w, pt.y);
      ctx.stroke();

      const label = lat === 0 ? 'EQ' : lat > 0 ? `${lat}N` : `${Math.abs(lat)}S`;
      ctx.fillText(label, r.x - 28, pt.y + 3);
    }
  }

  drawCoastlinesAndBorders(ctx) {
    const t = this.theme;
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.mapRect.x, this.mapRect.y, this.mapRect.w, this.mapRect.h);
    ctx.clip();

    // Subtle phosphor land tint
    ctx.fillStyle = `rgba(${t.rgb}, 0.048)`;
    for (const poly of LAND_FILLS || []) {
      if (poly.length < 3) continue;
      ctx.beginPath();
      const first = this.lonLatToScreen(poly[0][0], poly[0][1]);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < poly.length; i++) {
        const pt = this.lonLatToScreen(poly[i][0], poly[i][1]);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Faint 1983 political borders (behind bright coastlines)
    if (this.showBorders && COUNTRY_BORDERS) {
      ctx.strokeStyle = `rgba(${t.rgb}, 0.28)`;
      ctx.lineWidth = 0.8;
      ctx.lineJoin = 'round';
      for (const seg of COUNTRY_BORDERS) {
        if (seg.length < 2) continue;
        ctx.beginPath();
        const first = this.lonLatToScreen(seg[0][0], seg[0][1]);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < seg.length; i++) {
          const pt = this.lonLatToScreen(seg[i][0], seg[i][1]);
          ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      }
    }

    // Crisp glowing vector coastlines
    ctx.strokeStyle = t.mid;
    ctx.lineWidth = 1.1;
    ctx.lineJoin = 'round';
    ctx.shadowColor = t.glow;
    ctx.shadowBlur = 4;

    for (const seg of LAND_COASTS || []) {
      if (seg.length < 2) continue;
      ctx.beginPath();
      const first = this.lonLatToScreen(seg[0][0], seg[0][1]);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < seg.length; i++) {
        const pt = this.lonLatToScreen(seg[i][0], seg[i][1]);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  drawStrategicLines(ctx) {
    const t = this.theme;
    ctx.save();
    ctx.strokeStyle = t.dim;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 5]);

    for (const line of STRATEGIC_LINES) {
      ctx.beginPath();
      for (let i = 0; i < line.coords.length; i++) {
        const pt = this.lonLatToScreen(line.coords[i][0], line.coords[i][1]);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Label DEW LINE subtly along the Arctic perimeter
    const dewLabelPt = this.lonLatToScreen(-116, 71.5);
    ctx.font = '8px "SF Mono", Menlo, Monaco, "Courier New", monospace';
    ctx.fillStyle = t.dim;
    ctx.fillText('DEW LINE', dewLabelPt.x, dewLabelPt.y);

    ctx.restore();
  }

  drawRadarSweeps(ctx, sim) {
    if (this.reducedMotion) return;
    const t = this.theme;
    const radars = [
      { id: 'cheyenne', radius: 52, offset: 0 },
      { id: 'thule', radius: 44, offset: 2.1 },
      { id: 'moscow', radius: 52, offset: 4.0 },
    ];

    ctx.save();
    ctx.beginPath();
    ctx.rect(this.mapRect.x, this.mapRect.y, this.mapRect.w, this.mapRect.h);
    ctx.clip();

    for (const r of radars) {
      const site = SITES[r.id];
      if (!site) continue;
      const pt = this.lonLatToScreen(site.lon, site.lat);
      const ang = sim.radarAngle + r.offset;

      // Faint radar perimeter ring
      ctx.strokeStyle = `rgba(${t.rgb}, 0.12)`;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();

      // Sweeping beam wedge
      ctx.fillStyle = `rgba(${t.rgb}, 0.06)`;
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.arc(pt.x, pt.y, r.radius, ang - 0.35, ang);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = `rgba(${t.rgb}, 0.28)`;
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x + Math.cos(ang) * r.radius, pt.y + Math.sin(ang) * r.radius);
      ctx.stroke();
    }

    ctx.restore();
  }

  tryPlaceLabel(text, anchorX, anchorY, ctx, preferredOffsets) {
    const w = Math.ceil(ctx.measureText(text).width) + 4;
    const h = 11;
    const offsets = preferredOffsets || [
      [7, 3],
      [7, -7],
      [-w - 6, 3],
      [-w - 6, -7],
    ];
    const r = this.mapRect;
    for (const [ox, oy] of offsets) {
      const lx = anchorX + ox;
      const ly = anchorY + oy;
      const box = { x: lx - 2, y: ly - 9, w, h };
      if (box.x < r.x + 2 || box.x + box.w > r.x + r.w - 2) continue;
      if (box.y < r.y + 2 || box.y + box.h > r.y + r.h - 22) continue;
      let collides = false;
      for (const prev of this.labelBoxes) {
        if (
          box.x < prev.x + prev.w &&
          box.x + box.w > prev.x &&
          box.y < prev.y + prev.h &&
          box.y + box.h > prev.y
        ) {
          collides = true;
          break;
        }
      }
      if (!collides) {
        this.labelBoxes.push(box);
        return { x: lx, y: ly };
      }
    }
    return null;
  }

  drawSites(ctx, sim, nowMs) {
    const t = this.theme;
    const pulse = this.reducedMotion ? 0.7 : 0.55 + 0.45 * Math.sin(nowMs * 0.005);

    ctx.save();
    ctx.font = '8.5px "SF Mono", Menlo, Monaco, "Courier New", monospace';

    for (const [id, site] of Object.entries(SITES)) {
      const st = sim.siteState[id] || { hits: 0, activeLaunch: 0, locked: 0 };
      // Only show patrol submarines when actively launching or during briefing
      if (site.kind === 'sub' && st.activeLaunch <= 0 && st.hits === 0) continue;

      const pt = this.lonLatToScreen(site.lon, site.lat);
      const isHit = st.hits > 0;
      const isHot = st.activeLaunch > 0 || st.locked > 0;

      ctx.strokeStyle = isHot ? t.hot : isHit ? t.primary : t.mid;
      ctx.fillStyle = isHot ? t.hot : t.mid;
      ctx.lineWidth = isHot ? 1.4 : 1.0;

      if (site.kind === 'sub') {
        // Submarine diamond marker
        const s = 4;
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y - s);
        ctx.lineTo(pt.x + s * 1.4, pt.y);
        ctx.lineTo(pt.x, pt.y + s);
        ctx.lineTo(pt.x - s * 1.4, pt.y);
        ctx.closePath();
        ctx.stroke();
      } else if (site.side === 'US') {
        // US/NATO hollow square
        const s = site.kind === 'hq' ? 4 : 3;
        ctx.strokeRect(pt.x - s, pt.y - s, s * 2, s * 2);
        if (site.kind === 'hq') {
          ctx.fillRect(pt.x - 1, pt.y - 1, 2, 2);
        }
      } else {
        // USSR/Pact hollow triangle
        const s = site.kind === 'hq' ? 4.5 : 3.5;
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y - s);
        ctx.lineTo(pt.x + s, pt.y + s * 0.85);
        ctx.lineTo(pt.x - s, pt.y + s * 0.85);
        ctx.closePath();
        ctx.stroke();
      }

      // Target acquisition lock reticle during briefing/launch
      if (st.locked > 0 && !isHit) {
        ctx.strokeStyle = `rgba(${t.rgb}, ${(0.3 + 0.55 * pulse * st.locked).toFixed(2)})`;
        ctx.lineWidth = 1;
        const r = 8;
        ctx.beginPath();
        ctx.moveTo(pt.x - r, pt.y);
        ctx.lineTo(pt.x - 4, pt.y);
        ctx.moveTo(pt.x + 4, pt.y);
        ctx.lineTo(pt.x + r, pt.y);
        ctx.moveTo(pt.x, pt.y - r);
        ctx.lineTo(pt.x, pt.y - 4);
        ctx.moveTo(pt.x, pt.y + 4);
        ctx.lineTo(pt.x, pt.y + r);
        ctx.stroke();
      }

      // Crisp 1980s site label for major command centers or active launch sites (collision-free)
      if (PERMANENT_LABELS.has(id) || st.activeLaunch > 0.25) {
        const preferred = id === 'cheyenne'
          ? [[-38, 3], [7, -9], [7, 3]]
          : undefined;
        const pos = this.tryPlaceLabel(site.code, pt.x, pt.y, ctx, preferred);
        if (pos) {
          ctx.fillStyle = isHot ? t.hot : isHit ? t.primary : `rgba(${t.rgb}, 0.65)`;
          ctx.fillText(site.code, pos.x, pos.y);
        }
      }
    }

    ctx.restore();
  }

  drawMissiles(ctx, sim) {
    const t = this.theme;
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.mapRect.x, this.mapRect.y, this.mapRect.w, this.mapRect.h);
    ctx.clip();

    // 1) Completed arcs stay as ghostly monochrome phosphor lattice (iconic WarGames look!)
    for (const m of sim.missiles) {
      if (!m.done) continue;
      const p0 = this.toScreen(m.p0);
      const p1 = this.toScreen(m.p1);
      const p2 = this.toScreen(m.p2);

      ctx.strokeStyle = `rgba(${t.rgb}, ${m.isMirvChild ? 0.16 : 0.26})`;
      ctx.lineWidth = m.isMirvChild ? 0.8 : 1.0;
      ctx.setLineDash(m.side === 'USSR' ? [5, 4] : []);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
      ctx.stroke();
    }

    // 2) Active in-flight missiles: crisp bright vector trajectories drawn progressively!
    let labelsDrawn = 0;
    for (const m of sim.missiles) {
      if (m.done) continue;
      const p0 = this.toScreen(m.p0);
      const p1 = this.toScreen(m.p1);
      const p2 = this.toScreen(m.p2);

      const prog = Math.max(0.01, Math.min(1, m.progress));
      const steps = 34;
      const maxStep = Math.max(2, Math.floor(steps * prog));

      // Dim projected remainder path (faint ballistic prediction dotted line)
      ctx.strokeStyle = `rgba(${t.rgb}, 0.12)`;
      ctx.lineWidth = 0.75;
      ctx.setLineDash([2, 6]);
      ctx.beginPath();
      for (let i = maxStep; i <= steps; i++) {
        const u = i / steps;
        const pt = evalQuadratic(p0, p1, p2, u);
        if (i === maxStep) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();

      // Drawn active trajectory behind warhead
      ctx.strokeStyle = m.isMirvChild ? t.primary : t.hot;
      ctx.lineWidth = m.isMirvChild ? 1.15 : 1.65;
      ctx.shadowColor = t.glow;
      ctx.shadowBlur = 7;
      ctx.setLineDash(m.side === 'USSR' ? [6, 4] : []);
      ctx.beginPath();
      for (let i = 0; i <= maxStep; i++) {
        const u = (i / maxStep) * prog;
        const pt = evalQuadratic(p0, p1, p2, u);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Warhead tip (vector chevron oriented along tangent)
      const head = evalQuadratic(p0, p1, p2, prog);
      const prev = evalQuadratic(p0, p1, p2, Math.max(0, prog - 0.025));
      const angle = Math.atan2(head.y - prev.y, head.x - prev.x);

      ctx.save();
      ctx.translate(head.x, head.y);
      ctx.rotate(angle);
      ctx.fillStyle = t.hot;
      ctx.shadowColor = t.glow;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(-3.5, -3);
      ctx.lineTo(-1.5, 0);
      ctx.lineTo(-3.5, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Compact tracking ID beside select in-flight missiles (collision-free)
      if (!m.isMirvChild && labelsDrawn < 6 && prog > 0.12 && prog < 0.9) {
        ctx.shadowBlur = 0;
        ctx.font = '8.5px "SF Mono", Menlo, Monaco, "Courier New", monospace';
        const pos = this.tryPlaceLabel(m.id, head.x, head.y, ctx, [
          [8, -6],
          [8, 10],
          [-52, -6],
        ]);
        if (pos) {
          labelsDrawn++;
          ctx.fillStyle = t.primary;
          ctx.fillText(m.id, pos.x, pos.y);
        }
      }
    }

    ctx.shadowBlur = 0;
    ctx.setLineDash([]);
    ctx.restore();
  }

  drawImpacts(ctx, sim, _nowMs) {
    const t = this.theme;
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.mapRect.x, this.mapRect.y, this.mapRect.w, this.mapRect.h);
    ctx.clip();

    for (const imp of sim.impacts) {
      const pt = this.toScreen({ x: imp.x, y: imp.y });
      const age = imp.age;

      // Smooth expanding shockwave rings (no rapid strobing — WCAG safe)
      if (age < 3.6) {
        const p = age / 3.6;
        const ease = 1 - Math.pow(1 - p, 2.5);
        const r1 = 3 + ease * imp.maxRingRadius;
        const alpha = Math.max(0, 1 - p);

        // Soft phosphor flash core (smooth single decay over 0.8s)
        if (age < 0.85) {
          const coreAlpha = (1 - age / 0.85) * 0.55;
          const grad = ctx.createRadialGradient(pt.x, pt.y, 1, pt.x, pt.y, 18);
          grad.addColorStop(0, `rgba(${t.rgb}, ${coreAlpha.toFixed(2)})`);
          grad.addColorStop(1, `rgba(${t.rgb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 18, 0, Math.PI * 2);
          ctx.fill();
        }

        // Primary shockwave ring
        ctx.strokeStyle = `rgba(${t.rgb}, ${(alpha * 0.9).toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r1, 0, Math.PI * 2);
        ctx.stroke();

        // Secondary trailing ring
        if (age > 0.25) {
          const p2 = Math.min(1, (age - 0.25) / 3.1);
          const r2 = 2 + (1 - Math.pow(1 - p2, 2)) * (imp.maxRingRadius * 0.65);
          ctx.strokeStyle = `rgba(${t.rgb}, ${((1 - p2) * 0.55).toFixed(2)})`;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Classic 1980s vector starburst rays at detonation
        if (age < 1.35) {
          const rayAlpha = (1 - age / 1.35) * 0.95;
          const rayLen = 6 + (age / 1.35) * 10;
          ctx.strokeStyle = `rgba(${t.rgb}, ${rayAlpha.toFixed(2)})`;
          ctx.lineWidth = 1.2;
          for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            ctx.beginPath();
            ctx.moveTo(pt.x + Math.cos(a) * 2, pt.y + Math.sin(a) * 2);
            ctx.lineTo(pt.x + Math.cos(a) * rayLen, pt.y + Math.sin(a) * rayLen);
            ctx.stroke();
          }
        }
      }

      // Persistent ground-zero X marker + small crater ring
      ctx.strokeStyle = age < 1.5 ? t.hot : t.primary;
      ctx.lineWidth = 1.2;
      const xSize = 4;
      ctx.beginPath();
      ctx.moveTo(pt.x - xSize, pt.y - xSize);
      ctx.lineTo(pt.x + xSize, pt.y + xSize);
      ctx.moveTo(pt.x + xSize, pt.y - xSize);
      ctx.lineTo(pt.x - xSize, pt.y + xSize);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${t.rgb}, 0.35)`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  drawMapLegend(ctx) {
    const t = this.theme;
    const x = this.mapRect.x + 8;
    const y = this.mapRect.y + this.mapRect.h - 8;

    ctx.save();
    ctx.font = '9px "SF Mono", Menlo, Monaco, "Courier New", monospace';

    // Crisp opaque CRT backing strip so legend never overlaps coastlines
    ctx.fillStyle = t.bg;
    ctx.fillRect(x - 4, y - 11, 392, 15);
    ctx.strokeStyle = t.ghost;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 4, y - 11, 392, 15);

    ctx.fillStyle = t.mid;
    ctx.strokeStyle = t.primary;
    ctx.lineWidth = 1.2;

    // Solid line = US/NATO
    ctx.beginPath();
    ctx.moveTo(x + 2, y - 3);
    ctx.lineTo(x + 18, y - 3);
    ctx.stroke();
    ctx.fillText('US/NATO', x + 23, y);

    // Dashed line = USSR/PACT
    const x2 = x + 78;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x2, y - 3);
    ctx.lineTo(x2 + 16, y - 3);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillText('USSR/PACT', x2 + 21, y);

    // Markers
    const x3 = x2 + 88;
    ctx.fillText('□ US  △ USSR  ◇ SUB  ✕ IMPACT', x3, y);
    ctx.restore();
  }

  drawAssessmentOverlay(ctx, sim, nowMs) {
    const t = this.theme;
    const sum = sim.getAssessmentSummary();
    const boxW = Math.min(540, this.mapRect.w - 48);
    const boxH = sum.showStrangeGame ? 206 : 154;
    const bx = Math.round(this.mapRect.x + (this.mapRect.w - boxW) / 2);
    const by = Math.round(this.mapRect.y + (this.mapRect.h - boxH) / 2);

    ctx.save();

    // Solid CRT backdrop inside vector box
    ctx.fillStyle = 'rgba(2, 8, 16, 0.92)';
    if (this.themeKey === 'green') ctx.fillStyle = 'rgba(2, 11, 5, 0.92)';
    if (this.themeKey === 'amber') ctx.fillStyle = 'rgba(13, 7, 2, 0.92)';
    ctx.fillRect(bx, by, boxW, boxH);

    // Classic 1983 double vector border
    ctx.strokeStyle = t.primary;
    ctx.lineWidth = 1.5;
    ctx.shadowColor = t.glow;
    ctx.shadowBlur = 10;
    ctx.strokeRect(bx, by, boxW, boxH);

    ctx.shadowBlur = 0;
    ctx.strokeStyle = t.dim;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 4, by + 4, boxW - 8, boxH - 8);

    ctx.textAlign = 'center';
    const cx = bx + boxW / 2;

    // Header
    ctx.font = '11px "SF Mono", Menlo, Monaco, "Courier New", monospace';
    ctx.fillStyle = t.mid;
    ctx.fillText(`WOPR STRATEGIC ASSESSMENT  //  SCENARIO: ${sum.scenario}`, cx, by + 26);

    // Iconic WINNER: NONE headline
    ctx.font = 'bold 26px "SF Mono", Menlo, Monaco, "Courier New", monospace';
    ctx.fillStyle = t.hot;
    ctx.shadowColor = t.glow;
    ctx.shadowBlur = 12;
    ctx.fillText(`W I N N E R :   ${sum.winner}`, cx, by + 64);
    ctx.shadowBlur = 0;

    // Divider line
    ctx.strokeStyle = t.dim;
    ctx.beginPath();
    ctx.moveTo(bx + 24, by + 78);
    ctx.lineTo(bx + boxW - 24, by + 78);
    ctx.stroke();

    // Telemetry summary
    ctx.font = '11.5px "SF Mono", Menlo, Monaco, "Courier New", monospace';
    ctx.fillStyle = t.primary;
    ctx.fillText(
      `US/NATO SURVIVABILITY: ${sum.usSurvivability}     USSR/PACT SURVIVABILITY: ${sum.ussrSurvivability}`,
      cx,
      by + 102
    );
    ctx.fillText(
      `TOTAL YIELD: ${sum.totalMegatons.toLocaleString()} MT     EST. CASUALTIES: ${sum.totalCasualtiesM.toFixed(1)}M`,
      cx,
      by + 124
    );

    if (sum.showStrangeGame) {
      ctx.strokeStyle = t.dim;
      ctx.beginPath();
      ctx.moveTo(bx + 48, by + 140);
      ctx.lineTo(bx + boxW - 48, by + 140);
      ctx.stroke();

      ctx.font = 'bold 13px "SF Mono", Menlo, Monaco, "Courier New", monospace';
      ctx.fillStyle = t.hot;
      ctx.shadowColor = t.glow;
      ctx.shadowBlur = 8;
      ctx.fillText('A STRANGE GAME.', cx, by + 164);
      ctx.fillText('THE ONLY WINNING MOVE IS NOT TO PLAY.', cx, by + 186);
      ctx.shadowBlur = 0;
    } else {
      const blink = Math.floor(nowMs / 550) % 2 === 0;
      ctx.font = '10px "SF Mono", Menlo, Monaco, "Courier New", monospace';
      ctx.fillStyle = t.mid;
      ctx.fillText(
        blink ? 'OUTCOME: MUTUAL ANNIHILATION — QUEUING NEXT SCENARIO _' : 'OUTCOME: MUTUAL ANNIHILATION — QUEUING NEXT SCENARIO  ',
        cx,
        by + 144
      );
    }

    ctx.textAlign = 'left';
    ctx.restore();
  }
}

Object.assign(WOPR, {
  PHOSPHOR_THEMES,
  WoprRenderer,
});
})();
