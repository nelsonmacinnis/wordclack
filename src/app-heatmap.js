/* ============================================================
 * 打字背单词 · 实时艺术键盘热力图引擎（7 款装置 + 原生 Web Audio 微效）
 * 纯 Canvas 2D + 原生 Web Audio API，零外部依赖，静止后自动停帧（0% CPU）。
 * ============================================================ */

const HEATMAP_CATALOG = [
  { id: 'topo',     name: '等高线',   alts: ['纸白', '墨黑'] },
  { id: 'halftone', name: '网点纸',   alts: ['纸白', '墨黑'] },
  { id: 'flipdot',  name: '翻牌墙',   alts: ['交通黄', '象牙朱红'] },
  { id: 'louver',   name: '光栅',     alts: ['克莱因蓝', '墨黑朱红'] },
  { id: 'sand',     name: '沙盘',     alts: ['墨黑金沙', '纸白炭沙'] },
  { id: 'weave',    name: '织毯',     alts: ['暖陶红', '墨黑芥末'] },
  { id: 'grille',   name: '铝板',     alts: ['太空黑', '拉丝银'] },
];
const HEATMAP_METRIC_META = [
  { id: 'freq', short: '热度', name: '击键热度' },
  { id: 'rate', short: '错率', name: '错键率' },
  { id: 'ms',   short: '耗时', name: '击键耗时(ms)' },
];

const HM_ASPECT = 2.82;
const HM_CORE_INV = 1 / (2 * 0.082 * 0.082);
const HM_HALO_INV = 1 / (2 * 0.215 * 0.215);

/* QWERTY 26 字母 + 空格统一归一化坐标 */
const HM_KEYS = [];
const HM_KEY_MAP = {};
(function initHmKeys() {
  const stepX = 0.0855;
  const rowStarts = [0.115, 0.140, 0.178];
  const rowYs = [0.21, 0.44, 0.67];
  KEY_ROWS.forEach((row, r) => {
    row.forEach((k, c) => {
      const item = {
        k: k,
        label: k.toUpperCase(),
        x: rowStarts[r] + c * stepX,
        y: rowYs[r],
        col: c,
        row: r,
        lobes: null,
      };
      HM_KEYS.push(item);
      HM_KEY_MAP[k] = item;
    });
  });
  const sp = {
    k: 'space',
    label: 'SPACE',
    x: 0.48,
    y: 0.87,
    col: 4.5,
    row: 3,
    lobes: [
      { x: 0.34, y: 0.87 },
      { x: 0.48, y: 0.87 },
      { x: 0.62, y: 0.87 },
    ],
  };
  HM_KEYS.push(sp);
  HM_KEY_MAP.space = sp;
})();

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
function lerpRgb(a, b, t) {
  const p = clamp01(t);
  return 'rgb(' +
    Math.round(a[0] + (b[0] - a[0]) * p) + ',' +
    Math.round(a[1] + (b[1] - a[1]) * p) + ',' +
    Math.round(a[2] + (b[2] - a[2]) * p) + ')';
}
function rgbaStr(rgb, a) {
  return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + clamp01(a).toFixed(3) + ')';
}

/* ---------- 原生 Web Audio 装置微音效 ---------- */
let hmAudioCtx = null;
let hmNoiseBuf = null;
function ensureHmAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!hmAudioCtx) hmAudioCtx = new Ctx();
  if (hmAudioCtx.state === 'suspended') {
    try { hmAudioCtx.resume(); } catch (e) { /* 忽略 */ }
  }
  if (!hmNoiseBuf && hmAudioCtx) {
    const len = Math.floor(hmAudioCtx.sampleRate * 0.06);
    hmNoiseBuf = hmAudioCtx.createBuffer(1, len, hmAudioCtx.sampleRate);
    const data = hmNoiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
  }
  return hmAudioCtx;
}
function playHeatSound(style, key, hit) {
  if (!state.settings.heatmapOn || !state.settings.heatmapSound) return;
  try {
    const ctx = ensureHmAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const meta = HM_KEY_MAP[key] || HM_KEY_MAP.space;
    const pitchRatio = (hit === false ? 0.82 : 1) * (0.92 + (meta.col / 10) * 0.22);

    if (style === 'flipdot') {
      /* 机械翻牌双段短促 clack：电磁瞬击 + 圆片落位 */
      const src = ctx.createBufferSource();
      src.buffer = hmNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200 * pitchRatio, now);
      bp.Q.value = 2.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.065, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.026);
      src.connect(bp); bp.connect(g); g.connect(ctx.destination);
      src.start(now); src.stop(now + 0.03);

      const osc = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420 * pitchRatio, now + 0.008);
      osc.frequency.exponentialRampToValueAtTime(160 * pitchRatio, now + 0.036);
      g2.gain.setValueAtTime(0.045, now + 0.008);
      g2.gain.exponentialRampToValueAtTime(0.0008, now + 0.038);
      osc.connect(g2); g2.connect(ctx.destination);
      osc.start(now + 0.008); osc.stop(now + 0.042);
    } else if (style === 'sand') {
      /* 克拉尼声波板泛音微效 */
      const baseF = 520 * pitchRatio;
      [1, 2.756].forEach((mult, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseF * mult, now);
        g.gain.setValueAtTime(idx === 0 ? 0.038 : 0.016, now);
        g.gain.exponentialRampToValueAtTime(0.0006, now + (idx === 0 ? 0.085 : 0.055));
        osc.connect(g); g.connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.09);
      });
    } else if (style === 'grille') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2400 * pitchRatio, now);
      osc.frequency.exponentialRampToValueAtTime(1800 * pitchRatio, now + 0.04);
      g.gain.setValueAtTime(0.024, now);
      g.gain.exponentialRampToValueAtTime(0.0006, now + 0.045);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.05);
    } else if (style === 'weave') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360 * pitchRatio, now);
      osc.frequency.exponentialRampToValueAtTime(220 * pitchRatio, now + 0.045);
      g.gain.setValueAtTime(0.04, now);
      g.gain.exponentialRampToValueAtTime(0.0007, now + 0.05);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.055);
    } else {
      /* topo / halftone / louver：干爽纸面/光栅微触 */
      const src = ctx.createBufferSource();
      src.buffer = hmNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime((style === 'halftone' ? 3000 : style === 'louver' ? 1150 : 1650) * pitchRatio, now);
      bp.Q.value = style === 'louver' ? 3.5 : 1.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.048, now);
      g.gain.exponentialRampToValueAtTime(0.0007, now + 0.024);
      src.connect(bp); bp.connect(g); g.connect(ctx.destination);
      src.start(now); src.stop(now + 0.028);
    }
  } catch (e) { /* 静默容错 */ }
}

/* ---------- 底层数据标量场计算 ---------- */
function computeKeyWeights(metric) {
  const ks = state.keys || {};
  const out = {};
  if (metric === 'freq') {
    let maxN = 0;
    HM_KEYS.forEach((km) => {
      const r = ks[km.k];
      if (r && r.n > maxN) maxN = r.n;
    });
    if (maxN > 0) {
      HM_KEYS.forEach((km) => {
        const r = ks[km.k];
        if (r && r.n > 0) out[km.k] = Math.pow(r.n / maxN, 0.68);
      });
    }
  } else if (metric === 'rate') {
    HM_KEYS.forEach((km) => {
      const r = ks[km.k];
      if (r && r.n >= KEY_MIN_SAMPLES) {
        const rate = (r.bad / r.n) * 100;
        out[km.k] = rate <= 0 ? 0.07 : clamp01(0.12 + (rate / 10.5) * 0.88);
      }
    });
  } else if (metric === 'ms') {
    HM_KEYS.forEach((km) => {
      const r = ks[km.k];
      if (r && r.msN >= KEY_MIN_SAMPLES) {
        const avg = r.ms / r.msN;
        out[km.k] = clamp01(0.08 + ((avg - 115) / 320) * 0.92);
      }
    });
  }
  return out;
}

/* 键位坐标命中检测（统计画廊悬停/点击用） */
function heatmapKeyAt(nx, ny) {
  if (nx >= 0.24 && nx <= 0.72 && ny >= 0.78 && ny <= 0.96) return 'space';
  let best = '';
  let bestD2 = 0.056 * 0.056;
  for (let i = 0; i < HM_KEYS.length; i++) {
    const km = HM_KEYS[i];
    if (km.k === 'space') continue;
    const dx = (nx - km.x) * (HM_ASPECT * 0.44);
    const dy = ny - km.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = km.k; }
  }
  return best;
}

/* ---------- 单个画布实例引擎 ---------- */
function HeatmapView(tab, canvas) {
  this.tab = tab;
  this.canvas = canvas;
  this.ctx = canvas.getContext('2d');
  this.w = 0;
  this.h = 0;
  this.dpr = 1;
  this.rafId = 0;
  this.lastT = 0;
  this.dirty = true;
  this.active = false;
  this.impulses = [];
  this.boosts = {};
  this.hoverKey = '';
  this.selectedKey = '';

  /* 机械翻牌墙 56×20 物理态 */
  this.fdCols = 56;
  this.fdRows = 20;
  const fdN = this.fdCols * this.fdRows;
  this.fdAng = new Float32Array(fdN);
  this.fdVel = new Float32Array(fdN);
  this.fdInit = false;

  /* 声波沙盘 1500 粒流沙物理态 */
  this.sandN = 1500;
  this.sandX = new Float32Array(this.sandN);
  this.sandY = new Float32Array(this.sandN);
  this.sandVX = new Float32Array(this.sandN);
  this.sandVY = new Float32Array(this.sandN);
  this.sandSeed = new Float32Array(this.sandN);
  this.sandInit = false;
  this.sandEnergy = 0;
  this.sandSig = '';

  /* 等高线复用的标量场缓存 */
  this.topoCols = 74;
  this.topoRows = 26;
  this.topoGrid = new Float32Array((this.topoCols + 1) * (this.topoRows + 1));

  this._tick = this._tick.bind(this);
}

HeatmapView.prototype.resize = function () {
  if (!this.canvas) return false;
  const rect = this.canvas.getBoundingClientRect();
  const w = Math.floor(rect.width);
  const h = Math.floor(rect.height);
  if (w < 20 || h < 20) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (w !== this.w || h !== this.h || dpr !== this.dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dirty = true;
  }
  return true;
};

HeatmapView.prototype.stop = function () {
  if (this.rafId) {
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }
  this.lastT = 0;
  if (this.canvas) this.canvas.dataset.animating = '0';
};

HeatmapView.prototype.wake = function () {
  this.dirty = true;
  if (!this.active || !state.settings.heatmapOn) {
    this.stop();
    return;
  }
  if (!this.rafId) {
    this.lastT = performance.now();
    this.canvas.dataset.animating = '1';
    this.rafId = requestAnimationFrame(this._tick);
  }
};

HeatmapView.prototype.pulse = function (key, hit, withSound) {
  const km = HM_KEY_MAP[key];
  if (!km) return;
  this.boosts[key] = 1;
  this.impulses.push({
    k: key,
    x: km.x,
    y: km.y,
    t: 0,
    dur: 0.72,
    hit: hit !== false,
  });
  if (this.impulses.length > 16) this.impulses.shift();

  const style = state.settings.heatmapStyle;
  /* 翻牌墙：敲键瞬时给附近圆片施加斜轴翻转角冲量 */
  if (style === 'flipdot' && this.fdInit) {
    const cols = this.fdCols, rows = this.fdRows;
    for (let r = 0; r < rows; r++) {
      const ny = (r + 0.5) / rows;
      const dy = ny - km.y;
      for (let c = 0; c < cols; c++) {
        const nx = (c + 0.5) / cols;
        const dx = (nx - km.x) * HM_ASPECT;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < 0.38) {
          const idx = r * cols + c;
          const strength = (1 - d / 0.38) * 18;
          this.fdVel[idx] += strength * (hit === false ? -1.15 : 1);
        }
      }
    }
  }
  /* 声波沙盘：物理震飞周围沙粒再迅速重聚 */
  if (style === 'sand' && this.sandInit) {
    this.sandEnergy = 1;
    for (let i = 0; i < this.sandN; i++) {
      const dx = (this.sandX[i] - km.x) * HM_ASPECT;
      const dy = this.sandY[i] - km.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 0.34) {
        const f = (1 - d / 0.34) * 0.42;
        const ang = d > 0.002 ? Math.atan2(dy, dx) : (this.sandSeed[i] * 6.28318);
        const jitter = (Math.random() - 0.5) * 0.16;
        this.sandVX[i] += (Math.cos(ang) * f + jitter) / HM_ASPECT;
        this.sandVY[i] += Math.sin(ang) * f + jitter;
      }
    }
  }
  if (withSound) playHeatSound(style, key, hit);
  this.wake();
};

HeatmapView.prototype.buildPeaks = function () {
  const weights = computeKeyWeights(state.settings.heatmapMetric);
  const peaks = [];
  for (let i = 0; i < HM_KEYS.length; i++) {
    const km = HM_KEYS[i];
    const base = weights[km.k] || 0;
    const boost = this.boosts[km.k] || 0;
    const v = clamp01(base + boost * 0.85);
    if (v <= 0.003) continue;
    if (km.lobes) {
      for (let j = 0; j < km.lobes.length; j++) {
        peaks.push({ x: km.lobes[j].x, y: km.lobes[j].y, w: v * 0.78 });
      }
    } else {
      peaks.push({ x: km.x, y: km.y, w: v });
    }
  }
  return peaks;
};

HeatmapView.prototype.sampleField = function (nx, ny, peaks, includeWave) {
  let sum = 0;
  for (let i = 0; i < peaks.length; i++) {
    const p = peaks[i];
    const dx = (nx - p.x) * HM_ASPECT;
    const dy = ny - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > 0.46) continue;
    sum += p.w * (0.82 * Math.exp(-d2 * HM_CORE_INV) + 0.18 * Math.exp(-d2 * HM_HALO_INV));
  }
  if (includeWave && this.impulses.length) {
    for (let i = 0; i < this.impulses.length; i++) {
      const imp = this.impulses[i];
      const u = imp.t / imp.dur;
      const dx = (nx - imp.x) * HM_ASPECT;
      const dy = ny - imp.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const radius = 0.04 + u * 0.42;
      const band = Math.exp(-Math.pow((d - radius) / 0.055, 2));
      const fade = (1 - u) * (1 - u);
      sum += band * fade * 0.44;
    }
  }
  if (sum <= 0) return 0;
  return 1 - Math.exp(-1.18 * sum);
};

HeatmapView.prototype.stepPhysics = function (dt, peaks) {
  let moving = false;

  /* 衰减实时冲量波与单键抬升 */
  for (let i = this.impulses.length - 1; i >= 0; i--) {
    const imp = this.impulses[i];
    imp.t += dt;
    if (imp.t >= imp.dur) this.impulses.splice(i, 1);
    else moving = true;
  }
  const boostKeys = Object.keys(this.boosts);
  const decay = Math.exp(-dt * 4.8);
  for (let i = 0; i < boostKeys.length; i++) {
    const k = boostKeys[i];
    this.boosts[k] *= decay;
    if (this.boosts[k] < 0.002) delete this.boosts[k];
    else moving = true;
  }

  const style = state.settings.heatmapStyle;
  /* 机械翻牌墙 56×20 物理阻尼惯性 */
  if (style === 'flipdot') {
    const cols = this.fdCols, rows = this.fdRows;
    const stiff = 64, damp = 10.5;
    for (let r = 0; r < rows; r++) {
      const ny = (r + 0.5) / rows;
      for (let c = 0; c < cols; c++) {
        const nx = (c + 0.5) / cols;
        const idx = r * cols + c;
        const f = this.sampleField(nx, ny, peaks, true);
        const thresh = 0.34 + (((c & 1) * 2 + (r & 1)) * 0.035);
        const target = f > thresh ? Math.PI : 0;
        if (!this.fdInit) {
          this.fdAng[idx] = target;
          this.fdVel[idx] = 0;
        } else {
          const diff = target - this.fdAng[idx];
          const acc = diff * stiff - this.fdVel[idx] * damp;
          this.fdVel[idx] += acc * dt;
          this.fdAng[idx] += this.fdVel[idx] * dt;
          if (Math.abs(diff) > 0.005 || Math.abs(this.fdVel[idx]) > 0.008) {
            moving = true;
          } else {
            this.fdAng[idx] = target;
            this.fdVel[idx] = 0;
          }
        }
      }
    }
    this.fdInit = true;
  }

  /* 声波沙盘 1500 粒流沙共振聚拢 */
  if (style === 'sand') {
    const sig = state.settings.heatmapMetric + ':' + peaks.map((p) => p.x.toFixed(2) + '=' + p.w.toFixed(2)).join(',');
    if (!this.sandInit) {
      for (let i = 0; i < this.sandN; i++) {
        const s1 = ((i * 2654435761) >>> 0) / 4294967296;
        const s2 = (((i + 17) * 2246822519) >>> 0) / 4294967296;
        this.sandSeed[i] = s1;
        this.sandX[i] = 0.05 + s1 * 0.90;
        this.sandY[i] = 0.08 + s2 * 0.84;
        this.sandVX[i] = 0;
        this.sandVY[i] = 0;
      }
      this.sandInit = true;
      this.sandEnergy = 0.65;
      this.sandSig = sig;
    } else if (sig !== this.sandSig) {
      this.sandSig = sig;
      this.sandEnergy = Math.max(this.sandEnergy, 0.72);
    }

    /* 为每粒沙分配目标克拉尼共振环坐标 */
    const activePeaks = peaks.length ? peaks : HM_KEYS.slice(0, 26).map((km) => ({ x: km.x, y: km.y, w: 0.14 }));
    let totalW = 0;
    for (let i = 0; i < activePeaks.length; i++) totalW += activePeaks[i].w;
    const drag = Math.exp(-dt * 6.8);
    const pull = 12.5 * dt;
    let maxSpeed2 = 0;

    for (let i = 0; i < this.sandN; i++) {
      const seed = this.sandSeed[i];
      const seed2 = (((i + 53) * 1597334677) >>> 0) / 4294967296;
      let tx, ty;
      if (i % 6 === 0 && !peaks.length) {
        /* 无数据时的静态微弱克拉尼节线 */
        tx = 0.06 + seed * 0.88;
        ty = 0.21 + Math.floor((i % 18) / 6) * 0.23 + Math.sin(seed * 18.84) * 0.025;
      } else if (i % 11 === 0) {
        /* 共振盘面极淡背景微沙 */
        tx = 0.05 + seed * 0.90;
        ty = 0.09 + seed2 * 0.82;
      } else {
        let pick = ((i * 0.61803398875) % 1) * totalW;
        let pk = activePeaks[0];
        for (let j = 0; j < activePeaks.length; j++) {
          pick -= activePeaks[j].w;
          if (pick <= 0) { pk = activePeaks[j]; break; }
        }
        const ang = seed * 6.2831853 + (i % 7) * 0.9;
        const ringLayer = (i % 3 === 0) ? 0.056 : 0.030;
        const chladni = 1 + 0.14 * Math.cos(4 * ang);
        const jitter = (seed2 - 0.5) * 0.016;
        const ringR = Math.max(0.012, ringLayer * (0.64 + pk.w * 0.54) * chladni + jitter);
        tx = pk.x + (Math.cos(ang) * ringR) / HM_ASPECT;
        ty = pk.y + Math.sin(ang) * ringR;
      }
      const dx = tx - this.sandX[i];
      const dy = ty - this.sandY[i];
      this.sandVX[i] = (this.sandVX[i] + dx * pull) * drag;
      this.sandVY[i] = (this.sandVY[i] + dy * pull) * drag;
      this.sandX[i] = clamp01(this.sandX[i] + this.sandVX[i] * dt * 4.2);
      this.sandY[i] = clamp01(this.sandY[i] + this.sandVY[i] * dt * 4.2);
      const sp2 = this.sandVX[i] * this.sandVX[i] + this.sandVY[i] * this.sandVY[i] + dx * dx + dy * dy;
      if (sp2 > maxSpeed2) maxSpeed2 = sp2;
    }
    this.sandEnergy *= Math.exp(-dt * 2.2);
    if (this.sandEnergy > 0.008 || maxSpeed2 > 0.00018) moving = true;
    else this.sandEnergy = 0;
  }

  return moving;
};

/* ---------- 7 款装置渲染实现 ---------- */

/* 1. topo — 等高线地形（Marching Squares 实时等高线） */
HeatmapView.prototype.renderTopo = function (ctx, w, h, peaks, alt) {
  const bg = alt ? '#111315' : '#f6f4ee';
  const lowLine = alt ? [216, 222, 229] : [34, 32, 29];
  const accent = alt ? [255, 77, 54] : [224, 60, 38];

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  /* 极淡工程坐标底格 */
  ctx.strokeStyle = rgbaStr(lowLine, alt ? 0.045 : 0.045);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 28; x < w; x += 28) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
  for (let y = 28; y < h; y += 28) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
  ctx.stroke();

  /* 峰顶瑞士朱红微晕 */
  for (let i = 0; i < peaks.length; i++) {
    const p = peaks[i];
    if (p.w < 0.25) continue;
    const px = p.x * w, py = p.y * h;
    const rad = h * (0.14 + p.w * 0.12);
    const grad = ctx.createRadialGradient(px, py, 0, px, py, rad);
    grad.addColorStop(0, rgbaStr(accent, p.w * (alt ? 0.24 : 0.16)));
    grad.addColorStop(1, rgbaStr(accent, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  /* 采样标量场网格 */
  const cols = this.topoCols, rows = this.topoRows;
  const grid = this.topoGrid;
  const stride = cols + 1;
  for (let r = 0; r <= rows; r++) {
    const ny = r / rows;
    for (let c = 0; c <= cols; c++) {
      grid[r * stride + c] = this.sampleField(c / cols, ny, peaks, true);
    }
  }

  /* Marching Squares 8 档等高线 */
  const levels = [0.07, 0.16, 0.27, 0.39, 0.52, 0.65, 0.78, 0.89];
  const cellW = w / cols, cellH = h / rows;
  const edgePts = new Float32Array(8);

  for (let li = 0; li < levels.length; li++) {
    const lv = levels[li];
    const isPeak = li >= 5;
    ctx.beginPath();
    ctx.lineWidth = isPeak ? 1.35 : (li <= 1 ? 0.75 : 1.0);
    ctx.strokeStyle = isPeak
      ? rgbaStr(accent, 0.58 + (li - 5) * 0.16)
      : rgbaStr(lowLine, 0.11 + li * 0.055);

    for (let r = 0; r < rows; r++) {
      const y0 = r * cellH, y1 = y0 + cellH;
      const off = r * stride;
      for (let c = 0; c < cols; c++) {
        const tl = grid[off + c];
        const tr = grid[off + c + 1];
        const br = grid[off + stride + c + 1];
        const bl = grid[off + stride + c];
        const mask = (tl >= lv ? 8 : 0) | (tr >= lv ? 4 : 0) | (br >= lv ? 2 : 0) | (bl >= lv ? 1 : 0);
        if (mask === 0 || mask === 15) continue;

        const x0 = c * cellW, x1 = x0 + cellW;
        let cnt = 0;
        const pushPt = (px, py) => { edgePts[cnt++] = px; edgePts[cnt++] = py; };
        const interp = (a, b) => (Math.abs(b - a) < 1e-5 ? 0.5 : (lv - a) / (b - a));

        if ((tl >= lv) !== (tr >= lv)) pushPt(x0 + interp(tl, tr) * cellW, y0);
        if ((tr >= lv) !== (br >= lv)) pushPt(x1, y0 + interp(tr, br) * cellH);
        if ((br >= lv) !== (bl >= lv)) pushPt(x1 - interp(br, bl) * cellW, y1);
        if ((bl >= lv) !== (tl >= lv)) pushPt(x0, y1 - interp(bl, tl) * cellH);

        if (cnt === 4) {
          ctx.moveTo(edgePts[0], edgePts[1]);
          ctx.lineTo(edgePts[2], edgePts[3]);
        } else if (cnt === 8) {
          ctx.moveTo(edgePts[0], edgePts[1]);
          ctx.lineTo(edgePts[2], edgePts[3]);
          ctx.moveTo(edgePts[4], edgePts[5]);
          ctx.lineTo(edgePts[6], edgePts[7]);
        }
      }
    }
    ctx.stroke();
  }
};

/* 2. halftone — 热敏网点纸（高密度半调点阵） */
HeatmapView.prototype.renderHalftone = function (ctx, w, h, peaks, alt) {
  const bg = alt ? '#101215' : '#f7f5ef';
  const ink = alt ? [220, 225, 232] : [28, 29, 31];
  const signal = alt ? [255, 92, 44] : [240, 78, 35];

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const step = 8;
  const maxR = step * 0.45;
  const minR = 0.68;
  const offX = (w % step) * 0.5 + step * 0.5;
  const offY = (h % step) * 0.5 + step * 0.5;

  for (let y = offY; y < h; y += step) {
    const ny = y / h;
    for (let x = offX; x < w; x += step) {
      const nx = x / w;
      const f = this.sampleField(nx, ny, peaks, true);
      const r = minR + Math.pow(f, 0.85) * (maxR - minR);
      if (f > 0.48) {
        const mix = clamp01((f - 0.48) / 0.34);
        ctx.fillStyle = lerpRgb(ink, signal, mix);
      } else {
        ctx.fillStyle = rgbaStr(ink, 0.24 + f * 1.45);
      }
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
};

/* 3. flipdot — 机械翻牌墙（56×20 双面斜轴物理圆片，默认） */
HeatmapView.prototype.renderFlipdot = function (ctx, w, h, peaks, alt) {
  const bg = alt ? '#121417' : '#15171a';
  const darkFace = alt ? '#21252c' : '#23272e';
  const rim = 'rgba(255,255,255,0.05)';
  const litMid = alt ? [242, 237, 226] : [245, 196, 0];
  const litHot = alt ? [232, 61, 37] : [255, 214, 24];

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const cols = this.fdCols, rows = this.fdRows;
  const padX = Math.max(10, w * 0.025);
  const padY = Math.max(10, h * 0.05);
  const cellW = (w - padX * 2) / cols;
  const cellH = (h - padY * 2) / rows;
  const rad = Math.min(cellW, cellH) * 0.42;
  const diag = -Math.PI / 4;

  for (let r = 0; r < rows; r++) {
    const cy = padY + (r + 0.5) * cellH;
    const ny = (r + 0.5) / rows;
    for (let c = 0; c < cols; c++) {
      const cx = padX + (c + 0.5) * cellW;
      const nx = (c + 0.5) / cols;
      const idx = r * cols + c;
      const ang = this.fdAng[idx];
      const cosA = Math.cos(ang);
      const isLit = cosA < 0;
      const scaleY = Math.max(0.08, Math.abs(cosA));

      /* 暗槽底孔 */
      ctx.fillStyle = '#0c0d10';
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();

      /* 斜轴旋转的翻牌圆片 */
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(diag);
      ctx.scale(1, scaleY);
      if (isLit) {
        const f = this.sampleField(nx, ny, peaks, true);
        const hotMix = clamp01((f - 0.52) / 0.36);
        ctx.fillStyle = lerpRgb(litMid, litHot, hotMix);
      } else {
        ctx.fillStyle = darkFace;
      }
      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.96, 0, Math.PI * 2);
      ctx.fill();
      if (!isLit) {
        ctx.strokeStyle = rim;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
};

/* 4. louver — 欧普光栅百叶（等距建筑竖向光栅膨胀缎带） */
HeatmapView.prototype.renderLouver = function (ctx, w, h, peaks, alt) {
  const bg = alt ? '#111317' : '#f6f6f4';
  const baseInk = alt ? [210, 216, 224] : [24, 26, 31];
  const accent = alt ? [235, 59, 36] : [0, 56, 209];

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const pitch = 9.5;
  const cols = Math.floor(w / pitch);
  const startX = (w - (cols - 1) * pitch) * 0.5;
  const segs = 40;
  const segH = h / segs;

  const xsL = new Float32Array(segs + 1);
  const xsR = new Float32Array(segs + 1);

  for (let c = 0; c < cols; c++) {
    const cx = startX + c * pitch;
    const nx = cx / w;
    let maxF = 0;
    for (let s = 0; s <= segs; s++) {
      const ny = s / segs;
      const f = this.sampleField(nx, ny, peaks, true);
      if (f > maxF) maxF = f;
      const halfW = 0.72 + Math.pow(f, 0.9) * (pitch * 0.42);
      xsL[s] = cx - halfW;
      xsR[s] = cx + halfW;
    }

    /* 柱状丝带整体着色：平静区墨色极细，热区平滑折射信号色 */
    if (maxF > 0.24) {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      for (let k = 0; k <= 8; k++) {
        const ny = k / 8;
        const f = this.sampleField(nx, ny, peaks, true);
        const mix = clamp01((f - 0.22) / 0.55);
        grad.addColorStop(ny, lerpRgb(baseInk, accent, mix));
      }
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = rgbaStr(baseInk, alt ? 0.34 : 0.38);
    }

    ctx.beginPath();
    ctx.moveTo(xsL[0], 0);
    for (let s = 1; s <= segs; s++) ctx.lineTo(xsL[s], s * segH);
    for (let s = segs; s >= 0; s--) ctx.lineTo(xsR[s], s * segH);
    ctx.closePath();
    ctx.fill();
  }
};

/* 5. sand — 声波沙盘（物理克拉尼共振板 + 1500 粒流沙） */
HeatmapView.prototype.renderSand = function (ctx, w, h, peaks, alt) {
  const bg = alt ? '#f4f1ea' : '#111214';
  const gridCol = alt ? [34, 35, 38] : [232, 223, 208];
  const sandBase = alt ? [36, 37, 40] : [232, 223, 208];
  const sandHot = alt ? [223, 62, 38] : [240, 125, 36];

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  /* 共振板极淡参考圆与轴线 */
  ctx.strokeStyle = rgbaStr(gridCol, alt ? 0.06 : 0.055);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.5); ctx.lineTo(w, h * 0.5);
  ctx.moveTo(w * 0.5, 0); ctx.lineTo(w * 0.5, h);
  ctx.stroke();

  /* 活跃波纹环 */
  for (let i = 0; i < this.impulses.length; i++) {
    const imp = this.impulses[i];
    const u = imp.t / imp.dur;
    const rad = h * (0.04 + u * 0.36);
    ctx.strokeStyle = rgbaStr(sandHot, (1 - u) * 0.45);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(imp.x * w, imp.y * h, rad, 0, Math.PI * 2);
    ctx.stroke();
  }

  /* 1500 粒流沙渲染 */
  for (let i = 0; i < this.sandN; i++) {
    const nx = this.sandX[i], ny = this.sandY[i];
    const f = this.sampleField(nx, ny, peaks, true);
    const sz = 1.15 + (this.sandSeed[i] > 0.72 ? 0.55 : 0) + f * 0.5;
    if (f > 0.44) {
      ctx.fillStyle = lerpRgb(sandBase, sandHot, (f - 0.44) / 0.42);
    } else {
      ctx.fillStyle = rgbaStr(sandBase, 0.42 + f * 1.1);
    }
    ctx.fillRect(nx * w - sz * 0.5, ny * h - sz * 0.5, sz, sz);
  }
};

/* 6. weave — 提花织毯（包豪斯 Jacquard 2/2 斜纹织布） */
HeatmapView.prototype.renderWeave = function (ctx, w, h, peaks, alt) {
  const bg = alt ? '#15171b' : '#f3eee4';
  const warp = alt ? [42, 47, 56] : [220, 212, 198];
  const weftBase = alt ? [68, 74, 86] : [48, 45, 41];
  const weftHot = alt ? [223, 169, 34] : [204, 68, 41];

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const stepX = 7;
  const stepY = 6;
  const cols = Math.ceil(w / stepX);
  const rows = Math.ceil(h / stepY);

  /* 竖向经线底纹 */
  ctx.fillStyle = rgbaStr(warp, alt ? 0.55 : 0.72);
  for (let c = 0; c < cols; c++) {
    ctx.fillRect(c * stepX + 2, 0, 2.2, h);
  }

  /* 2/2 斜纹纬线提花浮线 */
  for (let r = 0; r < rows; r++) {
    const py = r * stepY;
    const ny = (py + stepY * 0.5) / h;
    for (let c = 0; c < cols; c++) {
      const px = c * stepX;
      const nx = (px + stepX * 0.5) / w;
      const f = this.sampleField(nx, ny, peaks, true);
      const isWeftTop = ((c + r) & 3) < 2;
      if (isWeftTop || f > 0.58) {
        const thick = 2.0 + f * 2.5;
        const yOff = (stepY - thick) * 0.5;
        if (f > 0.24) {
          const mix = clamp01((f - 0.24) / 0.46);
          ctx.fillStyle = lerpRgb(weftBase, weftHot, mix);
        } else {
          ctx.fillStyle = rgbaStr(weftBase, alt ? 0.48 : 0.26);
        }
        ctx.fillRect(px, py + yOff, stepX - 1, thick);
      }
    }
  }
};

/* 7. grille — 穿孔铝板（Dieter Rams 六角交错 CNC 金属格栅） */
HeatmapView.prototype.renderGrille = function (ctx, w, h, peaks, alt) {
  const bg = alt ? '#dfe2e6' : '#16181c';
  const holeDark = alt ? [35, 38, 43] : [10, 11, 14];
  const glowMid = alt ? [239, 93, 36] : [255, 152, 54];
  const glowCore = alt ? [255, 196, 128] : [255, 240, 210];

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  /* 拉丝银或阳极黑极淡金属纹理 */
  ctx.fillStyle = alt ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.018)';
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);

  const pitch = 11.5;
  const rowH = pitch * 0.866;
  const holeR = pitch * 0.31;
  const rows = Math.ceil(h / rowH) + 1;
  const cols = Math.ceil(w / pitch) + 1;

  for (let r = 0; r < rows; r++) {
    const cy = r * rowH + rowH * 0.5;
    if (cy > h + holeR) break;
    const ny = cy / h;
    const shift = (r & 1) ? pitch * 0.5 : 0;
    for (let c = 0; c < cols; c++) {
      const cx = c * pitch + shift;
      if (cx > w + holeR) break;
      const nx = cx / w;
      const f = this.sampleField(nx, ny, peaks, true);

      /* 热区底层柔和钨丝透光晕（仅在热区绘制，中间地带自然衰减） */
      if (f > 0.16) {
        const gAlpha = (f - 0.16) * (alt ? 0.22 : 0.34);
        ctx.fillStyle = rgbaStr(glowMid, gAlpha);
        ctx.beginPath();
        ctx.arc(cx, cy, holeR * (1.45 + f * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }

      /* 精密 CNC 圆孔 */
      if (f > 0.12) {
        const t1 = clamp01((f - 0.12) / 0.55);
        const t2 = clamp01((f - 0.65) / 0.35);
        ctx.fillStyle = t2 > 0 ? lerpRgb(glowMid, glowCore, t2) : lerpRgb(holeDark, glowMid, t1);
      } else {
        ctx.fillStyle = rgbaStr(holeDark, 1);
      }
      ctx.beginPath();
      ctx.arc(cx, cy, holeR, 0, Math.PI * 2);
      ctx.fill();

      /* 微弱倒角高光 */
      ctx.strokeStyle = alt ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(cx, cy, holeR + 0.3, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }
  }
};

/* ---------- 极简瑞士键位定位标记（仅作低干扰空间锚点与画廊选中框） ---------- */
HeatmapView.prototype.renderOverlay = function (ctx, w, h, style, alt, peaks) {
  const isLightBg =
    (style === 'topo' && !alt) ||
    (style === 'halftone' && !alt) ||
    (style === 'louver' && !alt) ||
    (style === 'sand' && alt) ||
    (style === 'weave' && !alt) ||
    (style === 'grille' && alt);

  const labelRgb = isLightBg ? [28, 30, 34] : [232, 236, 242];
  const focusColor = isLightBg ? '#181a1f' : '#ffffff';
  const baseAlpha = this.tab === 'stats' ? 0.34 : 0.22;
  const fontSize = this.tab === 'stats' ? 10.5 : 9.5;

  ctx.save();
  ctx.font = '600 ' + fontSize + 'px "SF Mono", ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < HM_KEYS.length; i++) {
    const km = HM_KEYS[i];
    const px = km.x * w;
    const py = km.y * h;
    const isSel = this.tab === 'stats' && this.selectedKey === km.k;
    const isHov = this.tab === 'stats' && this.hoverKey === km.k;
    const boost = this.boosts[km.k] || 0;

    if (isSel || isHov) {
      const bw = km.k === 'space' ? w * 0.44 : Math.max(24, w * 0.052);
      const bh = km.k === 'space' ? Math.max(18, h * 0.13) : Math.max(22, h * 0.16);
      ctx.strokeStyle = isSel ? focusColor : rgbaStr(labelRgb, 0.55);
      ctx.lineWidth = isSel ? 1.5 : 1;
      ctx.strokeRect(px - bw * 0.5, py - bh * 0.5, bw, bh);
    }

    const alpha = clamp01(baseAlpha + boost * 0.6 + (isSel || isHov ? 0.55 : 0));
    const onBrightFlip = style === 'flipdot' && this.sampleField(km.x, km.y, peaks, false) > 0.38;
    ctx.fillStyle = onBrightFlip ? rgbaStr([20, 22, 26], Math.max(0.55, alpha)) : rgbaStr(labelRgb, alpha);
    ctx.fillText(km.label, px, py);
  }
  ctx.restore();
};

HeatmapView.prototype.draw = function (peaks) {
  if (!this.w || !this.h) return;
  const ctx = this.ctx;
  const w = this.w, h = this.h;
  const style = state.settings.heatmapStyle;
  const alt = !!state.settings.heatmapAlt;

  if (style === 'topo') this.renderTopo(ctx, w, h, peaks, alt);
  else if (style === 'halftone') this.renderHalftone(ctx, w, h, peaks, alt);
  else if (style === 'louver') this.renderLouver(ctx, w, h, peaks, alt);
  else if (style === 'sand') this.renderSand(ctx, w, h, peaks, alt);
  else if (style === 'weave') this.renderWeave(ctx, w, h, peaks, alt);
  else if (style === 'grille') this.renderGrille(ctx, w, h, peaks, alt);
  else this.renderFlipdot(ctx, w, h, peaks, alt);

  this.renderOverlay(ctx, w, h, style, alt, peaks);
};

HeatmapView.prototype._tick = function (now) {
  this.rafId = 0;
  if (!this.active || !state.settings.heatmapOn) {
    this.stop();
    return;
  }
  if (!this.resize()) {
    this.stop();
    return;
  }
  const dt = Math.min(0.05, Math.max(0.001, (now - this.lastT) / 1000));
  this.lastT = now;

  const peaks = this.buildPeaks();
  const moving = this.stepPhysics(dt, peaks);
  this.draw(peaks);
  this.dirty = false;

  if (moving || this.dirty) {
    this.canvas.dataset.animating = '1';
    this.rafId = requestAnimationFrame(this._tick);
  } else {
    this.canvas.dataset.animating = '0';
  }
};

/* ---------- 全局多画布调度与回放 ---------- */
const hmViews = { practice: null, stats: null };
let hmReplayTimers = [];
let hmReplaying = false;
let hmResizeObserver = null;

function heatmapMount(tab, canvas) {
  if (!canvas) return null;
  if (hmViews[tab] && hmViews[tab].canvas === canvas) return hmViews[tab];
  if (hmViews[tab]) hmViews[tab].stop();
  const view = new HeatmapView(tab, canvas);
  hmViews[tab] = view;
  if (typeof ResizeObserver !== 'undefined') {
    if (!hmResizeObserver) {
      hmResizeObserver = new ResizeObserver(() => {
        Object.keys(hmViews).forEach((k) => {
          const v = hmViews[k];
          if (v && v.active && v.resize()) v.wake();
        });
      });
    }
    hmResizeObserver.observe(canvas);
  }
  return view;
}

function heatmapSync() {
  const on = !!state.settings.heatmapOn;
  const activeTab = ui.tab;
  const practiceVisible = on && activeTab === 'practice' && (!session || session.state !== 'done');
  const statsVisible = on && activeTab === 'stats';

  if (hmViews.practice) {
    hmViews.practice.active = practiceVisible;
    if (practiceVisible) {
      hmViews.practice.resize();
      hmViews.practice.wake();
    } else {
      hmViews.practice.stop();
    }
  }
  if (hmViews.stats) {
    hmViews.stats.active = statsVisible;
    if (statsVisible) {
      hmViews.stats.selectedKey = statsKey;
      hmViews.stats.hoverKey = statsHoverKey;
      hmViews.stats.resize();
      hmViews.stats.wake();
    } else {
      hmViews.stats.stop();
    }
  }
  if (!on || activeTab !== 'stats') heatmapStopReplay(true);
}

function heatmapPulse(key, hit) {
  if (!state.settings.heatmapOn) return;
  if (ui.tab === 'practice' && hmViews.practice && hmViews.practice.active) {
    hmViews.practice.pulse(key, hit, true);
  }
}

function heatmapIsReplaying() {
  return hmReplaying;
}

function heatmapStopReplay(silent) {
  hmReplayTimers.forEach((id) => clearTimeout(id));
  hmReplayTimers = [];
  if (!hmReplaying) return;
  hmReplaying = false;
  const btn = $('#btnReplayWave');
  if (btn) btn.textContent = '▶ 回放本轮热浪';
  if (!silent) updateStatsRead();
}

function heatmapStartReplay() {
  if (hmReplaying) {
    heatmapStopReplay(false);
    return;
  }
  const log = getReplayLog();
  if (!log || !log.length) {
    toast('先在「英文跟打」敲一轮，再回来回放本轮热浪');
    return;
  }
  if (!state.settings.heatmapOn) {
    toast('请先开启键盘热力图');
    return;
  }
  const view = hmViews.stats;
  if (!view || !view.active) return;

  hmReplaying = true;
  const btn = $('#btnReplayWave');
  if (btn) btn.textContent = '■ 停止回放';

  let acc = 40;
  for (let i = 0; i < log.length; i++) {
    const item = log[i];
    if (i > 0) {
      const rawDt = item.t - log[i - 1].t;
      const stepDt = Math.max(55, Math.min(240, rawDt || 110));
      acc += stepDt;
    }
    const idx = i;
    const tid = setTimeout(() => {
      if (!hmReplaying) return;
      view.pulse(item.k, item.hit, true);
      setText('#kbRead', '正在回放本轮热浪 ' + (idx + 1) + ' / ' + log.length + ' · ' + (item.k === 'space' ? '空格' : item.k));
    }, acc);
    hmReplayTimers.push(tid);
  }
  const endTid = setTimeout(() => {
    hmReplaying = false;
    hmReplayTimers = [];
    const b = $('#btnReplayWave');
    if (b) b.textContent = '▶ 回放本轮热浪';
    updateStatsRead();
  }, acc + 650);
  hmReplayTimers.push(endTid);
}

window.addEventListener('resize', () => {
  Object.keys(hmViews).forEach((k) => {
    const v = hmViews[k];
    if (v && v.active && v.resize()) v.wake();
  });
});
