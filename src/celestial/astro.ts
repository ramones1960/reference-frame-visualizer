// ============================================================
// 天球・春分点ビジュアライザー用の天文計算
//
// 扱う量：
//   - 太陽の黄経 λ☉・赤緯 δ☉（低精度式、教材用途には十分）
//   - 平均黄道傾斜角 ε（IAU 2006）
//   - 蓄積歳差 ψ_A（IAU 2006 多項式）
//   - 章動の主項 Δψ, Δε（18.6 年周期の月昇交点項のみ）
//   - 地球回転角 ERA（IAU 2000）と GMST（IAU 2006 級数）
//
// GMST − ERA が「CIO と春分点の赤経差（≒蓄積歳差の赤経成分）」であり、
// 旧パラダイム（春分点 + GMST）と新パラダイム（CIO + ERA）の
// 違いの正体になっている。
// ============================================================

export const DEG = Math.PI / 180;
export const ARCSEC = DEG / 3600;
const TWO_PI = 2 * Math.PI;

/** 角度を [0, 2π) に正規化する */
export function wrap2pi(a: number): number {
  return ((a % TWO_PI) + TWO_PI) % TWO_PI;
}

/** 角度を (−π, π] に正規化する */
export function wrapPi(a: number): number {
  const w = wrap2pi(a);
  return w > Math.PI ? w - TWO_PI : w;
}

/** J2000.0 エポック（2000-01-01 12:00 UTC ≈ TT）のミリ秒 */
export const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

/** UTC ミリ秒 → J2000 からの経過日数 */
export function daysFromJ2000(utcMs: number): number {
  return (utcMs - J2000_MS) / 86400000;
}

/**
 * 平均黄道傾斜角 ε_A [rad]（IAU 2006）
 * @param T - J2000 からのユリウス世紀数
 */
export function meanObliquity(T: number): number {
  return (84381.406 - 46.836769 * T - 0.0001831 * T * T) * ARCSEC;
}

/**
 * 太陽の黄経 λ☉ [rad]（低精度式、1950–2100 で誤差 ≲ 0.01°）
 * @param d - J2000 からの経過日数
 */
export function sunEclipticLongitude(d: number): number {
  const L = (280.460 + 0.9856474 * d) * DEG;  // 平均黄経
  const g = (357.528 + 0.9856003 * d) * DEG;  // 平均近点角
  // 中心差（軌道離心率による補正）を加える
  return wrap2pi(L + (1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG);
}

/** 太陽の赤緯 δ☉ [rad]：sin δ = sin ε · sin λ☉ */
export function sunDeclination(lambdaSun: number, eps: number): number {
  return Math.asin(Math.sin(eps) * Math.sin(lambdaSun));
}

/**
 * 蓄積歳差（赤道の黄経方向歳差）ψ_A [rad]（IAU 2006 多項式）
 * 春分点はこの分だけ黄道に沿って西向きに移動する（λ♈ = −ψ_A）。
 * 多項式の外挿なので数千年を超える範囲は定性的な近似。
 * @param T - J2000 からのユリウス世紀数
 */
export function precessionPsiA(T: number): number {
  return (5038.481507 * T - 1.0790069 * T * T - 0.00114045 * T * T * T) * ARCSEC;
}

/** 一般歳差の代表レート [″/年]（表示用） */
export const PRECESSION_RATE_ASY = 50.288;

/** 歳差の一周期 [年]（表示用、360°×3600″ ÷ 50.288″/年） */
export const PRECESSION_PERIOD_Y = 360 * 3600 / PRECESSION_RATE_ASY;

/**
 * 章動の主項（月軌道昇交点 Ω による 18.6 年周期項のみ）
 * @param d - J2000 からの経過日数
 * @returns dpsi: 黄経の章動 Δψ [rad], deps: 傾斜の章動 Δε [rad]
 */
export function nutationMain(d: number): { dpsi: number; deps: number } {
  const Om = (125.04452 - 0.05295376 * d) * DEG;
  return {
    dpsi: -17.20 * Math.sin(Om) * ARCSEC,
    deps: 9.203 * Math.cos(Om) * ARCSEC,
  };
}

/** 章動 18.6 年周期の表示用定数 */
export const NUTATION_PERIOD_Y = 18.6;

/**
 * 地球回転角 ERA [rad]（IAU 2000）
 * UT1 の純粋な一次式であり、春分点にも歳差・章動にも依存しない。
 * @param du - J2000 からの UT1 経過日数
 */
export function era(du: number): number {
  const f = 0.7790572732640 + 1.00273781191135448 * du;
  return wrap2pi((f - Math.floor(f)) * TWO_PI);
}

/**
 * GMST − ERA の差 [rad]（IAU 2006 級数）
 * ＝ CIO から見た春分点原点のずれ（蓄積歳差の赤経成分 + 微小補正）
 * @param T - J2000 からのユリウス世紀数
 */
export function gmstMinusEra(T: number): number {
  return (
    0.014506 +
    4612.156534 * T +
    1.3915817 * T * T -
    0.00000044 * T ** 3 -
    0.000029956 * T ** 4
  ) * ARCSEC;
}

/**
 * グリニッジ平均恒星時 GMST [rad]（IAU 2006）
 * GMST(春分点基準の回転角) = ERA(CIO 基準の回転角) + 原点差
 * @param du - J2000 からの UT1 経過日数（TT との差は無視する）
 */
export function gmst2006(du: number): number {
  return wrap2pi(era(du) + gmstMinusEra(du / 36525));
}
