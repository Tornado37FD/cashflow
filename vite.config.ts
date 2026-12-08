import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  // Relativní cesty: aplikace poběží na GitHub Pages pod libovolným názvem repa.
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeManifestIcons: false, // ikony už pokrývá globPatterns níž
      manifest: {
        name: 'Cashflow',
        short_name: 'Cashflow',
        description: 'Osobní finanční přehled',
        lang: 'cs',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#0E1726',
        background_color: '#0E1726',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Offline: kód, styly, ikony a jen latinková písma (čeština je v latin-ext).
        globPatterns: ['**/*.{js,css,html,svg,png}', '**/*-latin-*.woff2', '**/*-latin-ext-*.woff2'],
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts'],
  },
})
