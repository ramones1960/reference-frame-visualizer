// Vite 設定：3ページ構成（軌道ビュー / 座標変換ステップ / 天球と春分点）
import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        transform: resolve(__dirname, 'transform.html'),
        celestial: resolve(__dirname, 'celestial.html'),
      },
    },
  },
});
