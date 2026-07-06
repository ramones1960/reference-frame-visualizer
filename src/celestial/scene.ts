// ============================================================
// 天球・春分点ビジュアライザー 3Dシーン
//
// ワールド座標系 = 黄道座標系（J2000）:
//   +Z = 黄道極（不動とみなす）、+X = J2000 の春分点方向
//
// 赤道系の要素（赤道面・CIP・春分点矢印・地球）は equatorGroup に
// まとめ、クォータニオン Rz(λ♈)·Rx(ε) で傾ける。
// 歳差は λ♈ を変化させること（＝CIP が黄道極のまわりを回ること）
// として表現される。
//
// 色の意味:
//   アンバー系 … 黄道・太陽・春分点（旧パラダイム側）
//   青系       … 赤道・CIP
//   緑系       … CIO・ERA（新パラダイム側）
// ============================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { wrap2pi } from './astro';

/** 大円（黄道・赤道）の基準半径 [scene unit] */
const R = 3;
/** 天球の半径 */
const R_SPHERE = 3.4;
/** 地球の半径 */
const R_EARTH = 0.62;

/** シーンの配色（chapters.ts の凡例と対応させる） */
export const COLORS = {
  ecliptic: 0xd9a441,
  equator: 0x5f8fd6,
  equinox: 0xe8e6df,
  sun: 0xf5c542,
  cio: 0x57b573,
  greenwich: 0xffffff,
  j2000: 0x8a93a5,
} as const;

/** main.ts から渡される描画状態 */
export interface SceneState {
  chapter: number;      // 0: 春分点とは / 1: 歳差 / 2: パラダイム比較
  lambdaEq: number;     // 春分点の黄経（J2000 の X 軸基準）[rad]
  eps: number;          // 黄道傾斜角 [rad]
  lambdaSun: number;    // 太陽黄経（現在の春分点基準）[rad]
  earthSpin: number;    // 地球の自転角（春分点→グリニッジ = GMST）[rad]
  sigmaOffset: number;  // CIO の春分点からの角度（誇張込み・東向き正）[rad]
  eraAngle: number;     // ERA [rad]（σ→グリニッジ）
}

// ---- ユーティリティ ----------------------------------------------

/** ラベル用テキストスプライト（常に手前・カメラ正対） */
function makeLabel(text: string, color: string, scale = 0.34): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const setFont = (px: number) =>
    (ctx.font = `600 ${px}px "Hiragino Sans", "Noto Sans JP", sans-serif`);
  // ♈ などの記号がカラー絵文字で描かれないようテキスト表示を強制する
  const t = text.replace(/♈/g, '♈︎');
  // 長いラベルはフォントを縮めてキャンバスに収める
  setFont(52);
  const w = ctx.measureText(t).width;
  if (w > 488) setFont(Math.floor(52 * 488 / w));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(t, 256, 64);
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scale * 4, scale, 1);
  sprite.renderOrder = 999;
  return sprite;
}

/** 円周ライン（z=0 平面, 半径 r） */
function makeCircle(r: number, color: number, opacity = 1, dashed = false): THREE.Line {
  const pts: THREE.Vector3[] = [];
  for (let k = 0; k <= 128; k++) {
    const a = (k / 128) * 2 * Math.PI;
    pts.push(new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), 0));
  }
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color, dashSize: 0.11, gapSize: 0.07, transparent: opacity < 1, opacity })
    : new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
  const line = new THREE.Line(geom, mat);
  if (dashed) line.computeLineDistances();
  return line;
}

/** 半透明の円盤（z=0 平面, 半径 r） */
function makeDisk(r: number, color: number, opacity: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(r, 96),
    new THREE.MeshBasicMaterial({
      color, transparent: true, opacity,
      side: THREE.DoubleSide, depthWrite: false,
    }),
  );
  return mesh;
}

/** 始角→終角（東回り）を毎フレーム更新できる円弧 */
class DynamicArc {
  readonly line: THREE.Line;
  private readonly attr: THREE.BufferAttribute;
  private readonly segs = 128;

  constructor(private readonly radius: number, color: number) {
    const geom = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(new Float32Array((this.segs + 1) * 3), 3);
    geom.setAttribute('position', this.attr);
    this.line = new THREE.Line(geom, new THREE.LineBasicMaterial({ color, linewidth: 2 }));
    this.line.frustumCulled = false;
  }

  /** a0 から a1 まで東回り（正方向）に弧を描く */
  set(a0: number, a1: number): void {
    const span = wrap2pi(a1 - a0);
    for (let k = 0; k <= this.segs; k++) {
      const a = a0 + span * (k / this.segs);
      this.attr.setXYZ(k, this.radius * Math.cos(a), this.radius * Math.sin(a), 0);
    }
    this.attr.needsUpdate = true;
  }
}

/** 端点を毎フレーム更新できる2点ライン */
class DynamicLine {
  readonly line: THREE.Line;
  private readonly attr: THREE.BufferAttribute;

  constructor(color: number, dashed = false) {
    const geom = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(new Float32Array(6), 3);
    geom.setAttribute('position', this.attr);
    const mat = dashed
      ? new THREE.LineDashedMaterial({ color, dashSize: 0.08, gapSize: 0.05 })
      : new THREE.LineBasicMaterial({ color });
    this.line = new THREE.Line(geom, mat);
    this.line.frustumCulled = false;
  }

  set(a: THREE.Vector3, b: THREE.Vector3): void {
    this.attr.setXYZ(0, a.x, a.y, a.z);
    this.attr.setXYZ(1, b.x, b.y, b.z);
    this.attr.needsUpdate = true;
    if ((this.line.material as THREE.LineDashedMaterial).isLineDashedMaterial) {
      this.line.computeLineDistances();
    }
  }
}

/** 矢印＋ラベルのセット */
function makeArrow(
  dir: THREE.Vector3, len: number, color: number, labelText: string, labelColor: string,
): { arrow: THREE.ArrowHelper; label: THREE.Sprite } {
  const arrow = new THREE.ArrowHelper(
    dir.clone().normalize(), new THREE.Vector3(0, 0, 0), len, color, len * 0.06, len * 0.03,
  );
  const label = makeLabel(labelText, labelColor);
  label.position.copy(dir).normalize().multiplyScalar(len + 0.32);
  return { arrow, label };
}

/** 簡易地球（球＋赤道リング＋グリニッジ子午線） */
function makeEarth(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(
    new THREE.SphereGeometry(R_EARTH, 48, 24),
    new THREE.MeshLambertMaterial({ color: 0x1d4568 }),
  ));

  const rg = R_EARTH * 1.004;
  // 赤道リング
  g.add(makeCircle(rg, 0x5f8fd6, 0.9));

  // グリニッジ子午線（λ=0 の半円）を白でハイライト
  const pts: THREE.Vector3[] = [];
  for (let k = 0; k <= 48; k++) {
    const lat = -Math.PI / 2 + (k / 48) * Math.PI;
    pts.push(new THREE.Vector3(rg * Math.cos(lat), 0, rg * Math.sin(lat)));
  }
  g.add(new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: 0xe8e6df }),
  ));

  // 経線を薄く数本
  const meshMat = new THREE.LineBasicMaterial({ color: 0x3a638f, transparent: true, opacity: 0.6 });
  for (let lonDeg = 45; lonDeg < 360; lonDeg += 45) {
    const lon = lonDeg * Math.PI / 180;
    const mp: THREE.Vector3[] = [];
    for (let k = 0; k <= 48; k++) {
      const lat = -Math.PI / 2 + (k / 48) * Math.PI;
      mp.push(new THREE.Vector3(
        rg * Math.cos(lat) * Math.cos(lon),
        rg * Math.cos(lat) * Math.sin(lon),
        rg * Math.sin(lat),
      ));
    }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(mp), meshMat));
  }
  return g;
}

// ---- 章ごとのカメラ初期位置 --------------------------------------

const CAMERA_PRESETS: ReadonlyArray<[number, number, number]> = [
  [5.3, -5.6, 3.6],   // 章1: 黄道と赤道の交わりが見える斜め上
  [4.0, -5.0, 6.0],   // 章2: 極の円運動が見える高め
  [3.0, -5.4, 4.8],   // 章3: 赤道面の原点たちが見える上寄り
];

// ---- メインシーン -------------------------------------------------

export class CelestialScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  /** 赤道系（Rz(λ♈)·Rx(ε) を適用） */
  private equatorGroup = new THREE.Group();
  private earth: THREE.Group;

  // 黄道側の静的要素
  private seasonMarks = new THREE.Group();
  private j2000Arrow: THREE.ArrowHelper;
  private j2000Label: THREE.Sprite;

  // 太陽
  private sunGroup = new THREE.Group();
  private sunMesh: THREE.Mesh;
  private sunArrow: THREE.ArrowHelper;
  private sunLabel: THREE.Sprite;
  private declLine: DynamicLine;

  // 歳差章（章2）の要素
  private poleTrail: THREE.Line;
  private stars = new THREE.Group();

  // パラダイム章（章3）の要素（equatorGroup ローカル）
  private ch3Group = new THREE.Group();
  private gmstArc: DynamicArc;
  private eraArc: DynamicArc;
  private gmstLabel: THREE.Sprite;
  private eraLabel: THREE.Sprite;
  private sigmaMark: THREE.Mesh;
  private sigmaLabel: THREE.Sprite;
  private gwMark: THREE.Mesh;
  private gwLabel: THREE.Sprite;
  private gwLine: DynamicLine;

  private equinoxLabel: THREE.Sprite;

  private currentChapter = -1;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d0f13);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
    this.camera.up.set(0, 0, 1);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const light = new THREE.DirectionalLight(0xffffff, 1.4);
    light.position.set(5, -3, 4);
    this.scene.add(light);

    // ---- 天球（ごく薄いワイヤ球）----
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(R_SPHERE, 36, 18),
      new THREE.MeshBasicMaterial({ color: 0x39414f, wireframe: true, transparent: true, opacity: 0.09 }),
    );
    this.scene.add(sphere);

    // ---- 黄道面（不動・ワールド z=0）----
    this.scene.add(makeCircle(R, COLORS.ecliptic, 0.9));
    this.scene.add(makeDisk(R, COLORS.ecliptic, 0.05));
    const eclLabel = makeLabel('黄道面', '#d9a441', 0.3);
    eclLabel.position.set(-R * 0.72, -R * 0.72, 0.05);
    this.scene.add(eclLabel);
    const eclPole = makeArrow(new THREE.Vector3(0, 0, 1), R * 0.8, COLORS.ecliptic, '黄道極', '#d9a441');
    this.scene.add(eclPole.arrow, eclPole.label);

    // J2000 春分点の基準矢印（章2で表示：どれだけずれたかの物差し）
    const j2000 = makeArrow(new THREE.Vector3(1, 0, 0), R + 0.35, COLORS.j2000, '♈(J2000)＝ECIのX軸', '#8a93a5');
    this.j2000Arrow = j2000.arrow;
    this.j2000Label = j2000.label;
    this.j2000Label.position.add(new THREE.Vector3(-0.15, 0, -0.3));
    this.scene.add(this.j2000Arrow, this.j2000Label);

    // 季節マーカー（黄道上の太陽位置: 春分・夏至・秋分・冬至）
    const seasons: Array<[number, string]> = [
      [0, '春分 (3月)'], [90, '夏至 (6月)'], [180, '秋分 (9月)'], [270, '冬至 (12月)'],
    ];
    for (const [degAng, name] of seasons) {
      const a = degAng * Math.PI / 180;
      const p = new THREE.Vector3(R * Math.cos(a), R * Math.sin(a), 0);
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 12, 8),
        new THREE.MeshBasicMaterial({ color: COLORS.ecliptic }),
      );
      dot.position.copy(p);
      const lb = makeLabel(name, '#b98c37', 0.26);
      lb.position.copy(p).multiplyScalar(1.13).add(new THREE.Vector3(0, 0, -0.16));
      this.seasonMarks.add(dot, lb);
    }
    this.scene.add(this.seasonMarks);

    // ---- 太陽 ----
    this.sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 20, 12),
      new THREE.MeshBasicMaterial({ color: COLORS.sun }),
    );
    this.sunArrow = new THREE.ArrowHelper(
      new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 0), R, COLORS.sun, 0.16, 0.08,
    );
    this.sunLabel = makeLabel('太陽', '#f5c542', 0.28);
    this.declLine = new DynamicLine(COLORS.sun, true);
    this.sunGroup.add(this.sunMesh, this.sunArrow, this.sunLabel, this.declLine.line);
    this.scene.add(this.sunGroup);

    // ---- 赤道系グループ ----
    this.scene.add(this.equatorGroup);
    this.equatorGroup.add(makeCircle(R, COLORS.equator, 0.9));
    this.equatorGroup.add(makeDisk(R, COLORS.equator, 0.06));
    const eqLabel = makeLabel('天の赤道面', '#5f8fd6', 0.3);
    eqLabel.position.set(-R * 0.6, R * 0.78, 0.05);
    this.equatorGroup.add(eqLabel);

    // CIP（赤道系の極 = 自転軸方向）
    const cip = makeArrow(new THREE.Vector3(0, 0, 1), R * 0.95, COLORS.equator, 'CIP（自転軸の極）', '#5f8fd6');
    this.equatorGroup.add(cip.arrow, cip.label);

    // 春分点方向（両平面の交線 = 赤道系ローカル +X）
    const eq = makeArrow(new THREE.Vector3(1, 0, 0), R + 0.42, COLORS.equinox, '♈ 春分点', '#e8e6df');
    this.equinoxLabel = eq.label;
    this.equatorGroup.add(eq.arrow, eq.label);

    // 地球（自転軸 = 赤道系ローカル Z）
    this.earth = makeEarth();
    this.equatorGroup.add(this.earth);

    // ---- 章2: 極の軌跡（歳差円）と星 ----
    this.poleTrail = makeCircle(R * 0.95 * Math.sin(23.44 * Math.PI / 180), COLORS.equator, 0.55, true);
    this.poleTrail.position.z = R * 0.95 * Math.cos(23.44 * Math.PI / 180);
    this.scene.add(this.poleTrail);

    // 現在の北極星（ポラリス）と 12000 年後の極星（ベガ）: 黄道座標で配置
    const starDefs: Array<[string, number, number]> = [
      ['ポラリス（いまの北極星）', 88.6, 66.1],
      ['ベガ（約12000年後）', 285.3, 61.7],
    ];
    for (const [name, lonDeg, latDeg] of starDefs) {
      const lon = lonDeg * Math.PI / 180, lat = latDeg * Math.PI / 180;
      const p = new THREE.Vector3(
        Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat),
      ).multiplyScalar(R_SPHERE);
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      dot.position.copy(p);
      const lb = makeLabel(name, '#cfd6e2', 0.27);
      lb.position.copy(p).multiplyScalar(1.06);
      this.stars.add(dot, lb);
    }
    this.scene.add(this.stars);

    // ---- 章3: 回転角の比較（equatorGroup ローカルに配置）----
    this.gmstArc = new DynamicArc(R * 0.82, COLORS.ecliptic);
    this.eraArc = new DynamicArc(R * 0.66, COLORS.cio);
    this.gmstLabel = makeLabel('GMST（♈基準）', '#d9a441', 0.28);
    this.eraLabel = makeLabel('ERA（σ基準）', '#57b573', 0.28);
    this.sigmaMark = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 12, 8),
      new THREE.MeshBasicMaterial({ color: COLORS.cio }),
    );
    this.sigmaLabel = makeLabel('σ (CIO)', '#57b573', 0.28);
    this.gwMark = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 12, 8),
      new THREE.MeshBasicMaterial({ color: COLORS.greenwich }),
    );
    this.gwLabel = makeLabel('グリニッジ子午線', '#e8e6df', 0.27);
    this.gwLine = new DynamicLine(0x9aa3b2, true);
    this.ch3Group.add(
      this.gmstArc.line, this.eraArc.line, this.gmstLabel, this.eraLabel,
      this.sigmaMark, this.sigmaLabel, this.gwMark, this.gwLabel, this.gwLine.line,
    );
    this.equatorGroup.add(this.ch3Group);

    // ---- リサイズ・描画ループ ----
    const onResize = () => {
      const w = container.clientWidth, h = container.clientHeight;
      if (w === 0 || h === 0) return;
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    };
    new ResizeObserver(onResize).observe(container);
    onResize();

    this.renderer.setAnimationLoop(() => {
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
  }

  /** カメラを現在章の初期位置に戻す */
  resetCamera(): void {
    const p = CAMERA_PRESETS[Math.max(0, this.currentChapter)] ?? CAMERA_PRESETS[0];
    this.camera.position.set(p[0], p[1], p[2]);
    this.controls.target.set(0, 0, 0);
    this.camera.lookAt(0, 0, 0);
  }

  /** 状態に合わせてシーン全体を更新する */
  update(st: SceneState): void {
    // 章が変わったらカメラと表示物を切り替える
    if (st.chapter !== this.currentChapter) {
      this.currentChapter = st.chapter;
      this.resetCamera();
      const ch = st.chapter;
      this.seasonMarks.visible = ch === 0;
      this.sunGroup.visible = ch === 0;
      this.poleTrail.visible = ch === 1;
      this.stars.visible = ch === 1;
      this.j2000Arrow.visible = this.j2000Label.visible = ch === 1;
      this.ch3Group.visible = ch === 2;
      this.equinoxLabel.material.opacity = 1;
    }

    // ---- 赤道系の姿勢: Rz(λ♈)·Rx(ε) ----
    const qz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), st.lambdaEq);
    const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), st.eps);
    this.equatorGroup.quaternion.copy(qz.multiply(qx));

    // ---- 地球の自転（春分点→グリニッジ = GMST）----
    this.earth.rotation.z = st.earthSpin;

    // ---- 太陽（黄道上、現在の春分点から λ☉）----
    if (this.sunGroup.visible) {
      const a = st.lambdaEq + st.lambdaSun;
      const sunPos = new THREE.Vector3(R * Math.cos(a), R * Math.sin(a), 0);
      this.sunMesh.position.copy(sunPos);
      this.sunLabel.position.copy(sunPos).multiplyScalar(1.0).add(new THREE.Vector3(0, 0, 0.3));
      this.sunArrow.setDirection(sunPos.clone().normalize());
      this.sunArrow.setLength(R - 0.14, 0.16, 0.08);

      // 太陽の赤道面への正射影（赤緯の可視化）
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(this.equatorGroup.quaternion);
      const proj = sunPos.clone().sub(n.clone().multiplyScalar(sunPos.dot(n)));
      this.declLine.set(sunPos, proj);
    }

    // ---- 章3: 原点マーカーと回転角の弧 ----
    if (this.ch3Group.visible) {
      const thetaG = wrap2pi(st.earthSpin);          // ♈ → グリニッジ（= GMST）
      const sigmaA = st.sigmaOffset;                  // ♈ → σ（誇張込み）

      // グリニッジ子午線マーカー（赤道円上）
      const gw = new THREE.Vector3(R * Math.cos(thetaG), R * Math.sin(thetaG), 0);
      this.gwMark.position.copy(gw);
      this.gwLabel.position.copy(gw).multiplyScalar(1.12).add(new THREE.Vector3(0, 0, 0.32));
      this.gwLine.set(new THREE.Vector3(0, 0, 0), gw);

      // σ (CIO) マーカー
      const sg = new THREE.Vector3(R * Math.cos(sigmaA), R * Math.sin(sigmaA), 0);
      this.sigmaMark.position.copy(sg);
      this.sigmaLabel.position.copy(sg).multiplyScalar(1.0).add(new THREE.Vector3(0, 0, -0.28));

      // GMST 弧（♈ → グリニッジ）と ERA 弧（σ → グリニッジ）
      this.gmstArc.set(0, thetaG);
      this.eraArc.set(sigmaA, thetaG);

      // 弧の中間にラベルを置く
      const midG = wrap2pi(thetaG) / 2;
      this.gmstLabel.position.set(R * 0.82 * Math.cos(midG), R * 0.82 * Math.sin(midG), 0.22);
      const spanE = wrap2pi(thetaG - sigmaA);
      const midE = sigmaA + spanE / 2;
      this.eraLabel.position.set(R * 0.66 * Math.cos(midE), R * 0.66 * Math.sin(midE), -0.24);
    }
  }
}
