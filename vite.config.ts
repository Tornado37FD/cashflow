import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

// Přísná CSP (SPEC.md, sekce 2): jen vlastní soubory, přihlášení Microsoftu a Graph.
// Vkládá se jen do produkčního buildu – vývojový server Vite potřebuje inline skripty.
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  // OneDrive posílá obsah souborů z vlastních adres (dnes microsoftpersonalcontent.com, dřív files.1drv.com).
  // Kurzy ECB a ceny aktiv (data/market.ts) z veřejných API.
  "connect-src 'self' https://login.microsoftonline.com https://graph.microsoft.com https://my.microsoftpersonalcontent.com https://*.files.1drv.com https://api.frankfurter.dev https://api.coingecko.com https://api.gold-api.com https://www.alphavantage.co",
  // Tiché přihlášení MSAL běží ve skrytém iframu.
  "frame-src https://login.microsoftonline.com https://login.live.com",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ')

function contentSecurityPolicy(): Plugin {
  return {
    name: 'cashflow-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
        injectTo: 'head-prepend',
      },
    ],
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Relativní cesty: aplikace poběží na GitHub Pages pod libovolným názvem repa.
  base: './',
  build: {
    rolldownOptions: {
      // redirect.html = návratová stránka po přihlášení (MSAL 5 redirect bridge).
      input: { main: 'index.html', redirect: 'redirect.html' },
    },
  },
  plugins: [
    react(),
    contentSecurityPolicy(),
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
        // Návratová stránka přihlášení musí jít vždy ze sítě, nikdy z offline cache.
        globIgnores: ['redirect.html'],
        navigateFallbackDenylist: [/redirect\.html/],
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts'],
  },
})
