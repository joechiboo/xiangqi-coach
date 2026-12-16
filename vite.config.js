import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './', // 相對路徑，GitHub Pages 子目錄也能直接開
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: '象棋教練',
        short_name: '象棋教練',
        description: '三種難度對弈，記住你的棋路並指出怎麼下能提升勝率',
        lang: 'zh-Hant',
        display: 'standalone',
        start_url: './',
        scope: './',
        background_color: '#f4efe6',
        theme_color: '#7a4a22',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
})
