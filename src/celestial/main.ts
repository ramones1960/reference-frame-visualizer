// ============================================================
// 天球・春分点ビジュアライザー メインモジュール
// 章切り替え・時間スライダー・再生・ライブ数値の配線を担当
// ============================================================

import { CelestialScene } from './scene';
import type { SceneState } from './scene';
import { CHAPTERS } from './chapters';
import type { Derived } from './chapters';
import {
  DEG, ARCSEC, J2000_MS, daysFromJ2000, wrapPi,
  meanObliquity, sunEclipticLongitude, sunDeclination,
  precessionPsiA, nutationMain, era, gmst2006, gmstMinusEra,
} from './astro';

const R2D = 180 / Math.PI;

/** 章動の表示誇張倍率（実際の章動は最大 ±17″ 程度で肉眼では見えない） */
const NUT_EXAGG = 500;

// ---- 章ごとのスライダー・再生速度設定 -----------------------------

interface SliderCfg {
  min: number;
  max: number;
  step: number;
  /** [スライダー値の増分/秒, 表示ラベル] */
  speeds: Array<[number, string]>;
}

const SLIDER_CFG: SliderCfg[] = [
  // 章1: 2026-01-01 からの経過日数（2年分）
  { min: 0, max: 730, step: 0.25, speeds: [[3, '3日/秒'], [15, '15日/秒'], [60, '60日/秒']] },
  // 章2: J2000 からの経過年
  { min: -13000, max: 13000, step: 2, speeds: [[40, '40年/秒'], [400, '400年/秒'], [2500, '2500年/秒']] },
  // 章3: 選択年の 1月1日 12:00 UT からの経過秒（2日分）
  { min: 0, max: 172800, step: 30, speeds: [[300, '×300'], [1800, '×1800'], [10800, '×10800']] },
];

// ---- アプリケーション状態 -----------------------------------------

let chapter = 0;
/** 章ごとのスライダー現在値（章を往復しても保持する） */
const sliderVal = [78, 0, 0];   // 章1 は春分のころから開始
let ch2Nutation = false;
let ch3Year = 2026;
let ch3Exagg = 10;

let playing = false;
let playRaf = 0;
let lastMs = 0;

let scene: CelestialScene;

/** 章1 の基準日（2026-01-01 12:00 UT）の J2000 経過日数 */
const CH1_D0 = daysFromJ2000(Date.UTC(2026, 0, 1, 12, 0, 0));

// ---- DOM ヘルパー -------------------------------------------------

function $(id: string): HTMLElement {
  return document.getElementById(id)!;
}

function fmtDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-` +
    `${String(d.getUTCDate()).padStart(2, '0')}`;
}

function fmtDateTime(ms: number): string {
  const d = new Date(ms);
  return `${fmtDate(ms)} ${String(d.getUTCHours()).padStart(2, '0')}:` +
    `${String(d.getUTCMinutes()).padStart(2, '0')} UT`;
}

// ---- 春分・夏至などのジャンプ先（λ☉ が目標値になる日を数値探索） ----

function findSunLongitudeDay(targetDeg: number): number {
  const target = targetDeg * DEG;
  let best = 0, bestErr = Infinity;
  for (let day = 0; day <= 366; day += 0.02) {
    const err = Math.abs(wrapPi(sunEclipticLongitude(CH1_D0 + day) - target));
    if (err < bestErr) { bestErr = err; best = day; }
  }
  return Math.round(best / 0.25) * 0.25;
}

// ---- 状態 → 描画・表示 --------------------------------------------

/** 現在の状態からシーン状態と表示用派生値を計算する */
function compute(): { st: SceneState; d: Derived } {
  const d: Derived = {
    dateStr: '', lambdaSunDeg: 0, declDeg: 0, seasonNote: '',
    years: 0, psiADeg: 0, nutOn: ch2Nutation, dpsiArcsec: 0,
    utcStr: '', eraDeg: 0, gmstDeg: 0, eoArcsec: 0, exagg: ch3Exagg,
  };
  const st: SceneState = {
    chapter, lambdaEq: 0, eps: meanObliquity(0),
    lambdaSun: 0, earthSpin: 0, sigmaOffset: 0, eraAngle: 0,
  };

  if (chapter === 0) {
    // ---- 章1: 太陽の年周運動と春分点 ----
    const days = CH1_D0 + sliderVal[0];
    const lam = sunEclipticLongitude(days);
    st.eps = meanObliquity(days / 36525);
    st.lambdaSun = lam;
    st.earthSpin = gmst2006(days);
    d.dateStr = fmtDate(J2000_MS + days * 86400000);
    d.lambdaSunDeg = lam * R2D;
    d.declDeg = sunDeclination(lam, st.eps) * R2D;
    d.seasonNote = seasonNote(lam);
  } else if (chapter === 1) {
    // ---- 章2: 歳差・章動 ----
    const years = sliderVal[1];
    const T = years / 100;
    const psiA = precessionPsiA(T);
    st.lambdaEq = -psiA;
    st.eps = meanObliquity(T);
    d.years = Math.round(years);
    d.psiADeg = psiA * R2D;
    if (ch2Nutation) {
      const nut = nutationMain(years * 365.25);
      st.lambdaEq += NUT_EXAGG * nut.dpsi;
      st.eps += NUT_EXAGG * nut.deps;
      d.dpsiArcsec = nut.dpsi / ARCSEC;
    }
  } else {
    // ---- 章3: GMST vs ERA ----
    const du0 = daysFromJ2000(Date.UTC(ch3Year, 0, 1, 12, 0, 0));
    const du = du0 + sliderVal[2] / 86400;
    const T = du / 36525;
    const eraV = era(du);
    const gmstV = gmst2006(du);
    const eo = gmstMinusEra(T);
    st.lambdaEq = -precessionPsiA(T);
    st.eps = meanObliquity(T);
    st.earthSpin = gmstV;
    st.eraAngle = eraV;
    st.sigmaOffset = eo * ch3Exagg;
    d.utcStr = fmtDateTime(J2000_MS + du * 86400000);
    d.eraDeg = eraV * R2D;
    d.gmstDeg = gmstV * R2D;
    d.eoArcsec = eo / ARCSEC;
  }
  return { st, d };
}

/** 太陽黄経から季節の注記文字列を作る */
function seasonNote(lam: number): string {
  const lamDeg = lam * R2D;
  const events: Array<[number, string]> = [
    [0, '春分 — 太陽が♈方向、赤緯 0°'],
    [90, '夏至 — 赤緯が最大 (+23.4°)'],
    [180, '秋分 — 赤緯 0°（北→南へ）'],
    [270, '冬至 — 赤緯が最小 (−23.4°)'],
  ];
  for (const [deg, label] of events) {
    if (Math.abs(wrapPi((lamDeg - deg) * DEG)) < 1.5 * DEG) return label;
  }
  if (lamDeg < 90) return '春（春分 → 夏至）';
  if (lamDeg < 180) return '夏（夏至 → 秋分）';
  if (lamDeg < 270) return '秋（秋分 → 冬至）';
  return '冬（冬至 → 春分）';
}

/** シーン・ライブ数値・時間表示を更新する */
function refresh(): void {
  const { st, d } = compute();
  scene.update(st);
  $('chapter-live').innerHTML = CHAPTERS[chapter].live(d);

  // 時間表示
  if (chapter === 0) {
    $('time-main').textContent = d.dateStr;
    $('time-sub').textContent = `λ☉ = ${d.lambdaSunDeg.toFixed(1)}°`;
  } else if (chapter === 1) {
    const sign = d.years >= 0 ? '+' : '−';
    $('time-main').textContent = `J2000 ${sign} ${Math.abs(d.years).toLocaleString()} 年`;
    $('time-sub').textContent = `ψ_A = ${d.psiADeg.toFixed(1)}°`;
  } else {
    $('time-main').textContent = d.utcStr;
    $('time-sub').textContent = `GMST−ERA = ${d.eoArcsec.toFixed(1)}″`;
  }
}

// ---- 章の切り替え --------------------------------------------------

function setChapter(k: number): void {
  stopPlay();
  chapter = k;
  const def = CHAPTERS[k];
  const cfg = SLIDER_CFG[k];

  // タブのアクティブ状態
  document.querySelectorAll<HTMLElement>('.chapter-tab').forEach((tab, i) => {
    tab.classList.toggle('active', i === k);
  });

  // HUD・解説・数式・凡例
  $('hud-chapter').textContent = `${def.tabNum} ${def.tabTitle}`;
  $('hud-note').textContent = def.hud;
  $('chapter-title').textContent = `${def.tabNum} — ${def.tabTitle}`;
  $('chapter-theory').innerHTML = def.theory;
  $('chapter-formula').innerHTML = def.formula;
  $('chapter-legend').innerHTML = def.legend.map(l =>
    `<div class="legend-row"><span class="legend-swatch" style="background:${l.color}"></span>` +
    `<span>${l.label}</span></div>`,
  ).join('');

  // スライダーと速度セレクト
  const slider = $('time-slider') as HTMLInputElement;
  slider.min = String(cfg.min);
  slider.max = String(cfg.max);
  slider.step = String(cfg.step);
  slider.value = String(sliderVal[k]);
  const speedSel = $('speed-select') as HTMLSelectElement;
  speedSel.innerHTML = cfg.speeds.map(([v, label], i) =>
    `<option value="${v}" ${i === 1 ? 'selected' : ''}>${label}</option>`,
  ).join('');

  buildExtraControls();
  refresh();
}

// ---- 章ごとの追加コントロール --------------------------------------

function buildExtraControls(): void {
  const wrap = $('extra-controls');

  if (chapter === 0) {
    // 春分・夏至・秋分・冬至へのジャンプボタン
    wrap.innerHTML = `
      <div class="select-row">
        <span>ジャンプ:</span>
        <button class="btn btn-small" data-jump="0">春分</button>
        <button class="btn btn-small" data-jump="90">夏至</button>
        <button class="btn btn-small" data-jump="180">秋分</button>
        <button class="btn btn-small" data-jump="270">冬至</button>
      </div>`;
    wrap.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach(btn => {
      btn.addEventListener('click', () => {
        setSlider(findSunLongitudeDay(Number(btn.dataset.jump)));
      });
    });
  } else if (chapter === 1) {
    wrap.innerHTML = `
      <label class="check-row">
        <input type="checkbox" id="chk-nutation" ${ch2Nutation ? 'checked' : ''}>
        章動を表示（±17″ を ×${NUT_EXAGG} に誇張）
      </label>
      <div class="select-row">
        <button class="btn btn-small" id="btn-j2000">J2000 に戻す</button>
      </div>`;
    $('chk-nutation').addEventListener('change', (ev) => {
      ch2Nutation = (ev.target as HTMLInputElement).checked;
      refresh();
    });
    $('btn-j2000').addEventListener('click', () => setSlider(0));
  } else {
    wrap.innerHTML = `
      <div class="select-row">
        <span>年:</span>
        <select id="sel-year" class="input-field">
          ${[2000, 2026, 2050, 2100, 2200].map(y =>
            `<option value="${y}" ${y === ch3Year ? 'selected' : ''}>${y}年</option>`).join('')}
        </select>
        <span>σの誇張:</span>
        <select id="sel-exagg" class="input-field">
          ${[[1, 'なし (実寸)'], [10, '×10'], [50, '×50']].map(([v, label]) =>
            `<option value="${v}" ${v === ch3Exagg ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
      </div>`;
    $('sel-year').addEventListener('change', (ev) => {
      ch3Year = Number((ev.target as HTMLSelectElement).value);
      refresh();
    });
    $('sel-exagg').addEventListener('change', (ev) => {
      ch3Exagg = Number((ev.target as HTMLSelectElement).value);
      refresh();
    });
  }
}

// ---- 時間コントロール ----------------------------------------------

function setSlider(v: number): void {
  sliderVal[chapter] = v;
  ($('time-slider') as HTMLInputElement).value = String(v);
  refresh();
}

function playTick(now: number): void {
  const dt = (now - lastMs) / 1000;
  lastMs = now;
  const cfg = SLIDER_CFG[chapter];
  const speed = parseFloat(($('speed-select') as HTMLSelectElement).value);
  let v = sliderVal[chapter] + dt * speed;
  // 範囲を超えたら先頭へループ
  if (v > cfg.max) v = cfg.min + (v - cfg.max);
  sliderVal[chapter] = v;
  ($('time-slider') as HTMLInputElement).value = String(v);
  refresh();
  if (playing) playRaf = requestAnimationFrame(playTick);
}

function togglePlay(): void {
  if (playing) { stopPlay(); return; }
  playing = true;
  $('btn-play').textContent = '⏸ 停止';
  lastMs = performance.now();
  playRaf = requestAnimationFrame(playTick);
}

function stopPlay(): void {
  playing = false;
  cancelAnimationFrame(playRaf);
  $('btn-play').textContent = '▶ 再生';
}

// ---- 初期化 --------------------------------------------------------

window.addEventListener('DOMContentLoaded', () => {
  scene = new CelestialScene($('viewport'));

  // 章タブを生成
  const tabs = $('chapter-tabs');
  CHAPTERS.forEach((def, k) => {
    const btn = document.createElement('button');
    btn.className = 'chapter-tab';
    btn.innerHTML = `<span class="num">${def.tabNum}</span>${def.tabTitle}`;
    btn.addEventListener('click', () => setChapter(k));
    tabs.appendChild(btn);
  });

  $('btn-play').addEventListener('click', togglePlay);
  $('btn-camera').addEventListener('click', () => scene.resetCamera());

  const slider = $('time-slider') as HTMLInputElement;
  slider.addEventListener('input', () => {
    sliderVal[chapter] = parseFloat(slider.value);
    refresh();
  });

  // ←/→ キーで章移動
  window.addEventListener('keydown', (ev) => {
    if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement) return;
    if (ev.key === 'ArrowRight' && chapter < CHAPTERS.length - 1) setChapter(chapter + 1);
    if (ev.key === 'ArrowLeft' && chapter > 0) setChapter(chapter - 1);
  });

  setChapter(0);
});
