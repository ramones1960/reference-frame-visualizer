# アプリ動作検証レポート

- 実施日: 2026-07-06
- 方法: `npm test`（理論検証）＋ Vite 開発サーバーを起動し、ヘッドレス Chromium（Playwright）で実際に UI を操作してスクリーンショットを取得
- 環境: Linux コンテナ、Chromium headless 1600×950

## 結果サマリー

| 項目 | 結果 |
|---|---|
| `npm test`（Vallado 例題との照合 全20項目） | ✅ ALL PASS |
| index.html: TLE 入力 → 衛星追加 → ECI 描画 | ✅ 正常 |
| index.html: ECEF / RTN / 地上トラック切替 | ✅ 正常 |
| index.html: 月慣性系・月固定系（明示入力時） | ✅ 正常 |
| index.html: 時刻再生・スライダー・2画面同期 | ✅ 動作（下記バグ①あり） |
| transform.html: STEP 0→7 ナビゲーション・数値表示 | ✅ 正常 |
| transform.html: 軌道要素適用・時刻再生（GMST 更新） | ✅ 正常 |
| コンソールエラー | favicon.ico の 404 のみ（軽微） |

## 発見したバグ（→ 修正済み）

### バグ① 軌道要素タブで Ω・ω・M₀ を空欄のままにすると軌道が消える（NaN）

`src/tle.ts` の `parseElements()` が空文字を `parseFloat('') = NaN` のまま通すため、
プレースホルダ（"0"）を信じて空欄のまま「＋ 衛星を追加」すると、全座標が NaN になり
**エラーも出ずに凡例だけ表示されて軌道線・マーカーが描画されない**。

- 再現: 軌道要素タブで a=3000, e=0.05, i=90 のみ入力（中心天体=月）→ 追加 → LCF 表示
- 証拠: `screenshots/09-lcf-nan-vs-zero.png`
  （空欄で追加した MoonSat-blank は凡例のみ、0 を明示入力した MoonSat-zero は正常に極軌道を描画）
- Plotly トレース実測: 空欄追加時 `x = [null, null, null, ...]`、0 明示時 `x = [2850, 2848.9, ...]`
- **修正**: `parseElements()`（`src/tle.ts`）で任意の角度要素（i, Ω, ω, M₀）は空欄・非数値なら
  既定値 0 を適用し、必須の a・e は非数値なら明示的にエラーを投げるようにした
- **修正後の確認**: 同じ空欄入力で `x = [2850, 2848.9, ...]` となり月周回軌道が正常描画
  （`screenshots/14-fixed-lcf-blank-fields.png`）。a 空欄時は従来どおりダイアログで弾かれる

### バグ② 1画面→2画面切替時に Plotly プロットが再サイズされない

`setViewMode()`（`src/app.ts`）は Leaflet の `invalidateSize` は呼ぶが Plotly の
リサイズを行わないため、2画面に切り替えた直後は左パネルのプロットが
旧幅（1320px）のままコンテナ（658px）からはみ出して描画され、右半分が見切れる。
ブラウザウィンドウをリサイズすると正常化する。

- 実測: 切替直後 `container=658px, plotly layout width=1320px` → ウィンドウリサイズ後 `657.5px`
- 証拠: `screenshots/07-index-2pane.png` / `10-2pane-fresh.png`（左ペインの地球が右にはみ出し、タイトル・Z軸が見切れ）
- **修正**: `plot.ts` に `resizePlotly()`（`Plotly.Plots.resize` のラッパー、未初期化・非表示時はスキップ）を追加し、
  `setViewMode()` と `onFrameChange()` の Leaflet 再計算と同じタイミングで呼ぶようにした
- **修正後の確認**: 2画面切替直後 `container=658 / layout width=658`、1画面復帰後 `1320 / 1320`、
  地上トラック→3D 切替後のパネル1も `658 / 658` と追従（`screenshots/15-fixed-2pane.png`）

## 軽微な問題

- **favicon.ico が無い**: 両ページで 404 が 1 件出る。実害なし。
- **地上トラックの地図タイル**: 検証環境ではプロキシの制約で CARTO タイルの取得が
  ブロックされ背景地図が灰色になったが、タイル URL 自体は有効（curl では HTTP 200）で、
  軌道トラック線・衛星マーカーの描画と時刻更新は正常。通常のネットワーク環境では問題ないはず。

## 正常動作の証拠キャプチャ

| ファイル | 内容 |
|---|---|
| `02-index-eci-iss.png` | TLE から追加した ISS×2 の ECI 軌道 |
| `03-index-ecef.png` | ECEF（地球固定）表示 |
| `04-index-groundtrack.png` | 地上トラック（Leaflet、トラック線・現在位置マーカー） |
| `05-index-rtn.png` | RTN/LVLH（基準衛星原点の相対軌道） |
| `08-index-playing.png` | 時刻再生中（8分55秒経過、マーカー移動を確認） |
| `09-lcf-nan-vs-zero.png` | バグ①の比較証拠（月固定系） |
| `11-transform-step0.png` | 変換ステップ STEP0（ケプラー方程式、数値パネル） |
| `12-transform-step4.png` | STEP4（Rz(Ω)→ECI、回転行列表示） |
| `12-transform-step7.png` | STEP7（ENU・方位仰角） |
| `13-transform-play.png` | 軌道要素変更適用＋時刻再生後（GMST 283.957°、直下点表示） |
| `14-fixed-lcf-blank-fields.png` | バグ①修正後: 空欄フィールドでも月周回軌道が描画 |
| `15-fixed-2pane.png` | バグ②修正後: 2画面切替直後から両ペインが正しくフィット |

## 検証手順（再現方法）

```bash
npm install
npm test          # 理論検証: ALL PASS を確認
npm run dev       # http://localhost:5173
# index.html: TLE を貼って「＋ 衛星を追加」→ 各座標系に切替
# transform.html: 「次へ ▶」で STEP 0→7、「適用」「時刻再生」を操作
```
