import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const host = process.env.TAURI_DEV_HOST;
// Bind to IPv4 loopback explicitly. `localhost` can resolve to ::1 first (Node 17+), and on
// machines where IPv6 loopback is blocked the dev server would then be unreachable.
const DEV_HOST = '127.0.0.1';
const debugBuild = Boolean(process.env.TAURI_ENV_DEBUG);

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@tests': fileURLToPath(new URL('./tests', import.meta.url)),
    },
  },
  // Tauri expects a fixed port and prints Rust errors itself.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host ?? DEV_HOST,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    // WebView2 is an evergreen Chromium, so modern output is safe.
    target: 'es2022',
    minify: !debugBuild,
    sourcemap: debugBuild,
    // Two pages: the app, and the small global Quick Add window (docs/features/notifications-tray-hotkeys.md).
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        quickAdd: fileURLToPath(new URL('./quick-add.html', import.meta.url)),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: ['src/domain/**/*.test.ts'],
      thresholds: { lines: 90 },
    },
  },
});
