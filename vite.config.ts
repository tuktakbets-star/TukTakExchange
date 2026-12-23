import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const stripAiStudioAttachments = () => ({
  name: 'strip-aistudio-attachments',
  apply: 'build' as const,
  closeBundle() {
    const outDir = path.resolve(__dirname, 'dist', 'assets', 'aistudio');
    if (fs.existsSync(outDir)) {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  },
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [
      react(),
      tailwindcss(),
      stripAiStudioAttachments(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'logo.png',
          'icon.svg',
          'operator-icon.svg',
          'admin-icon.svg',
          'apple-touch-icon.png',
          'operator-apple-touch-icon.png',
          'admin-apple-touch-icon.png',
          'operator-manifest.webmanifest',
          'admin-manifest.webmanifest',
          'sw-notifications.js',
        ],
        manifest: {
          id: '/',
          name: 'TukTak Exchange',
          short_name: 'TukTak Ex',
          description: 'Global expat fintech platform for seamless currency exchange and fast international transfers.',
          theme_color: '#020617',
          background_color: '#020617',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          mode: 'production',
          sourcemap: false,
          inlineWorkboxRuntime: false,
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          navigateFallback: null,
          navigateFallbackDenylist: [/^\/api\//, /^\/src\//, /^\/node_modules\//, /^\/@/],
          maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
          importScripts: ['/sw-notifications.js'],
          globPatterns: [
            'logo.png',
            'icon.svg',
            'pwa-192x192.png',
            'pwa-512x512.png',
          ],
          globIgnores: ['**/assets/aistudio/**', 'assets/aistudio/**'],
          runtimeCaching: [
            {
              urlPattern: ({ request }) => request.mode === 'navigate',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'tuktak-html-cache',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24,
                },
              },
            },
            {
              urlPattern: /\/assets\/.*\.(?:js|css|jpg|jpeg|png|webp|svg)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'tuktak-assets-cache',
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 14,
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
    ],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      reportCompressedSize: false,
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (/\/node_modules\/(clsx|tailwind-merge|class-variance-authority|use-sync-external-store|reselect)\//.test(id)) {
              return 'vendor-react';
            }
            if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts';
            if (id.includes('html5-qrcode')) return 'vendor-qr';
            if (id.includes('framer-motion') || id.includes('/node_modules/motion/')) return 'vendor-motion';
            if (id.includes('i18next')) return 'vendor-i18n';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (/\/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) {
              return 'vendor-react';
            }
          },
        },
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-router-dom',
        'lucide-react',
        '@supabase/supabase-js',
        'framer-motion',
        'i18next',
        'react-i18next',
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
