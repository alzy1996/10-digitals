import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { CACHE_HOSTS, startsWith } from './src/ai/shared/cdn.js';

const runtimeCaching = CACHE_HOSTS.map(({ prefix, cache }) => ({
  urlPattern: startsWith(prefix),
  handler: 'CacheFirst',
  options: {
    cacheName: cache,
    expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 365 },
    cacheableResponse: { statuses: [0, 200] },
    rangeRequests: true,
  },
}));

// Our own files that load only when they are needed: the nail model never changes under its name, the pictures may.
// The hero video is left out (browsers ask for it in pieces).
runtimeCaching.push(
  { urlPattern: /\/models\/[^/?]+\.tflite$/, handler: 'CacheFirst', options: { cacheName: 'careandus-models', expiration: { maxEntries: 4 } } },
  { urlPattern: /\/hair\/[^/?]+\.(?:webp|json)$/, handler: 'StaleWhileRevalidate', options: { cacheName: 'careandus-hair', expiration: { maxEntries: 60 } } },
  { urlPattern: /\/site\/[^/?]+\.(?:webp|json)$/, handler: 'StaleWhileRevalidate', options: { cacheName: 'careandus-site', expiration: { maxEntries: 60 } } },
);

/** The font packages also bring the old .woff files. Every browser that can run this app (WebGL2) reads .woff2. */
const modernFonts = {
  name: 'modern-fonts',
  enforce: 'pre',
  transform(code, id) {
    if (!id.includes('@fontsource') || !/\.css($|\?)/.test(id)) return null;
    return { code: code.replace(/,\s*url\([^)]*\.woff\)\s*format\((['"])woff\1\)/g, ''), map: null };
  },
};

// Mode "pages" (npm run build:pages) is the GitHub Pages demo at alzy1996.github.io/10-digitals/careandus/.
export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? '/10-digitals/careandus/' : '/',
  plugins: [
    modernFonts,
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icons/sprite.svg', 'icons/favicon.svg', 'templates/*.csv'],
      manifest: {
        name: 'Care & Us',
        short_name: 'Care & Us',
        description: 'Hair, nails and beard in one salon system, with the Agreement Card',
        lang: 'ar',
        dir: 'rtl',
        theme_color: '#141312',
        background_color: '#FAF9F7',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,csv}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/__/],
        cleanupOutdatedCaches: true,
        runtimeCaching,
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    // the app, and the privacy page that opens without it
    rollupOptions: { input: ['index.html', 'privacy.html'] },
  },
  server: { port: 5173, host: true },
  preview: { port: 4173, host: true },
}));
