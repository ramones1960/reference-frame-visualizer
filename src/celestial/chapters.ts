// ============================================================
// 天球・春分点ビジュアライザー 章コンテンツ定義
// 解説・数式・凡例・ライブ数値の HTML を生成する
// ============================================================

/** main.ts が毎フレーム計算して渡す表示用の派生値 */
export interface Derived {
  // 章1
  dateStr: string;        // 表示日付
  lambdaSunDeg: number;   // 太陽黄経 [deg]
  declDeg: number;        // 太陽赤緯 [deg]
  seasonNote: string;     // 「春分の直前」などの注記
  // 章2
  years: number;          // J2000 からの経過年
  psiADeg: number;        // 蓄積歳差 [deg]
  nutOn: boolean;
  dpsiArcsec: number;     // 章動 Δψ [″]（誇張前の実値）
  // 章3
  utcStr: string;
  eraDeg: number;
  gmstDeg: number;
  eoArcsec: number;       // GMST − ERA [″]
  exagg: number;          // σ 位置の表示誇張倍率
}

function row(label: string, value: string, accent = false): string {
  return `<div class="live-row"><span class="lbl">${label}</span>` +
    `<span class="val${accent ? ' accent' : ''}">${value}</span></div>`;
}

export interface ChapterDef {
  tabNum: string;
  tabTitle: string;
  hud: string;
  theory: string;
  formula: string;
  legend: Array<{ color: string; label: string }>;
  live(d: Derived): string;
}

export const CHAPTERS: ChapterDef[] = [
  // ============================================================
  {
    tabNum: '第1章',
    tabTitle: '春分点とは何か',
    hud: '春分点 = 黄道と天の赤道の交点',
    theory:
      '<p>地球の公転面を天球に投影した大円が<b>黄道</b>。地球から見ると' +
      '太陽は1年かけて黄道上を一周する（黄色の矢印が現在の太陽方向）。</p>' +
      '<p>一方、地球の自転軸は公転面から約 23.4° 傾いているため、' +
      '赤道を天球に広げた<b>天の赤道面</b>は黄道面と 23.4° で交わる。' +
      '2つの面の交線のうち、<b>太陽が南から北へ赤道を横切る側</b>の方向が' +
      '<span class="kw">春分点 ♈</span> —— 毎年3月20日ごろ、太陽がちょうど' +
      'この方向に来る。</p>' +
      '<p>春分点は「空のどこを経度ゼロにするか」を決める基準であり、' +
      '<b>ECI（J2000）座標系の X 軸</b>はまさにこの方向を向いている。' +
      '再生ボタンで1年を回し、点線（太陽の赤道面からの高さ＝赤緯）が' +
      'ゼロになる瞬間を確かめてほしい。</p>',
    formula:
      'sin δ☉ = sin ε · sin λ☉ （ε = 23.44°）<br>' +
      '春分: λ☉ = 0° で δ☉ が 負 → 正 に交差<br>' +
      '夏至: λ☉ = 90°, 秋分: 180°, 冬至: 270°',
    legend: [
      { color: '#d9a441', label: '黄道面（太陽の通り道）' },
      { color: '#5f8fd6', label: '天の赤道面（自転軸に直交）' },
      { color: '#e8e6df', label: '♈ 春分点 = 両平面の交線 = ECIのX軸' },
      { color: '#f5c542', label: '太陽と赤緯の投影線（点線）' },
    ],
    live: (d) =>
      row('日付', d.dateStr) +
      row('太陽黄経 λ☉', d.lambdaSunDeg.toFixed(2) + '°') +
      row('太陽赤緯 δ☉', d.declDeg.toFixed(2) + '°') +
      (d.seasonNote ? row('いまの位置', d.seasonNote, true) : ''),
  },

  // ============================================================
  {
    tabNum: '第2章',
    tabTitle: '歳差 — 動く春分点とCIP',
    hud: '自転軸(CIP)は約25,800年で黄道極を一周する',
    theory:
      '<p>春分点は実は固定されていない。太陽と月の引力が地球の赤道の' +
      'ふくらみにトルクを及ぼし、自転軸の方向（<span class="kw">CIP：' +
      '天球中間極</span>）はコマの首振りのように<b>黄道極のまわりを' +
      '約25,800年かけて一周</b>する。これが<b>歳差</b>。</p>' +
      '<p>自転軸が動けば赤道面も動き、黄道との交線＝<b>春分点も' +
      '黄道に沿って年に約50.3″ずつ西へ移動</b>する。年スライダーを' +
      '動かすと、青い破線の円に沿って CIP が進み、♈ が灰色の' +
      '「♈(J2000)」からずれていくのがわかる。現在ポラリスを指す軸は' +
      '約12,000年後にはベガの近くを指す。</p>' +
      '<p>つまり「春分点基準の座標系」は時刻を決めないと定まらない。' +
      '<b>ECI（J2000）とは、2000年1月1日12時の平均春分点と平均赤道を' +
      '凍結して慣性系として使う約束</b>なのだ。さらに月軌道の変動による' +
      '18.6年周期の小さな揺れ＝<b>章動</b>が重なる（チェックで誇張表示）。</p>',
    formula:
      'λ♈(t) = −ψ_A(t) （春分点の黄経）<br>' +
      'ψ_A ≈ 5038.48″·T − 1.079″·T² （T: J2000からの世紀）<br>' +
      '　　 ≈ 50.29″/年 → 周期 ≈ 25,772 年<br>' +
      '章動: Δψ ≈ −17.2″·sin Ω （周期 18.6 年）',
    legend: [
      { color: '#5f8fd6', label: 'CIP と赤道面／破線 = 歳差による極の軌跡' },
      { color: '#e8e6df', label: '♈ その時代の春分点' },
      { color: '#8a93a5', label: '♈(J2000) 凍結された基準 = ECIのX軸' },
      { color: '#ffffff', label: 'ポラリス／ベガ（時代ごとの北極星）' },
    ],
    live: (d) => {
      const sign = d.years >= 0 ? '+' : '−';
      return (
        row('時代', `J2000 ${sign} ${Math.abs(d.years).toLocaleString()} 年`) +
        row('蓄積歳差 ψ_A', d.psiADeg.toFixed(2) + '°') +
        row('春分点の移動', (-d.psiADeg).toFixed(2) + '°（黄道に沿って西へ）', true) +
        row('歳差レート', '50.29 ″/年') +
        (d.nutOn ? row('章動 Δψ（実値）', d.dpsiArcsec.toFixed(1) + '″ （表示は×500誇張）') : '')
      );
    },
  },

  // ============================================================
  {
    tabNum: '第3章',
    tabTitle: '春分点 vs CIO — GMSTとERA',
    hud: '同じ自転を2つの原点から測る（旧: ♈ / 新: σ）',
    theory:
      '<p>ECI → ECEF 変換に必要なのは「地球がどれだけ自転したか」という' +
      '角度。角度を測るには赤道上に<b>経度の原点</b>が要る。ここに' +
      '新旧2つの流儀がある。</p>' +
      '<p><b>旧パラダイム（春分点基準）</b>：原点に ♈ をとり、' +
      '♈からグリニッジ子午線までの角度を<span class="kw">GMST' +
      '（グリニッジ平均恒星時）</span>とする。だが第2章の通り ♈ は' +
      '歳差で動くため、GMST には自転だけでなく<b>春分点の移動分が' +
      '混入</b>し、式は時刻の多項式を含む。</p>' +
      '<p><b>新パラダイム（IAU 2000/2006, CIO基準）</b>：CIP の赤道上に' +
      '「赤道上を回転しない」ように定義した点 <span class="kw">CIO' +
      '（天球中間原点, σ）</span>を置き、σ からグリニッジまでの角度' +
      '<span class="kw">ERA（地球回転角）</span>で自転を表す。ERA は' +
      '<b>UT1 の純粋な一次式</b>になり、自転と歳差・章動がきれいに分離する。</p>' +
      '<p>両者の差 GMST − ERA が「♈ と σ の間隔」＝蓄積歳差の赤経成分。' +
      'J2000 では約 0 で、<b>年に約46″ずつ開いていく</b>。実寸では小さい' +
      'ため、σ の位置は誇張倍率をかけて表示できる（数値は常に実値）。</p>',
    formula:
      'ERA(du) = 2π·(0.7790572732640 + 1.00273781191135448·du)<br>' +
      '　　du: J2000からのUT1経過日数 — 純粋な一次式<br>' +
      'GMST = ERA + 0.014506″ + 4612.1565″·T + 1.3916″·T² + …<br>' +
      '　　（追加項 = 蓄積歳差の赤経成分 ≈ ♈ と σ の間隔）<br>' +
      '<span class="note">※ 章動（GAST との差）と極運動は本ページでは省略</span>',
    legend: [
      { color: '#d9a441', label: 'GMST：♈ → グリニッジ の角度（旧）' },
      { color: '#57b573', label: 'ERA：σ(CIO) → グリニッジ の角度（新）' },
      { color: '#e8e6df', label: '♈ 春分点原点／グリニッジ子午線' },
      { color: '#5f8fd6', label: 'CIP 赤道（角度を測る面）' },
    ],
    live: (d) =>
      row('UT1', d.utcStr) +
      row('ERA（新・σ基準）', d.eraDeg.toFixed(4) + '°') +
      row('GMST（旧・♈基準）', d.gmstDeg.toFixed(4) + '°') +
      row('差 GMST − ERA', d.eoArcsec.toFixed(2) + '″ = ' + (d.eoArcsec / 3600).toFixed(4) + '°', true) +
      (d.exagg > 1 ? row('σ の表示', `×${d.exagg} に誇張中（数値は実値）`) : ''),
  },
];
