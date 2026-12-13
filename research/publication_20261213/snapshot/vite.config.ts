import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { ServerResponse } from 'node:http';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_HARNESS_DEV_URL');
  const harnessTarget = env.VITE_HARNESS_DEV_URL || 'http://127.0.0.1:8787';
  return {
  plugins: [react()],
  envPrefix: ['VITE_SUPABASE_', 'VITE_HARNESS_', 'VITE_PREVIEW_', 'VITE_RAZORPAY_', 'VITE_APP_', 'VITE_FLUTTERPAD_URL'],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  server: {
    port: 5173,
    strictPort: false,
    watch: { ignored: ['**/.flutterforge/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.flutterforge/**'] },
    proxy: {
      // Local DeepSeek Harness engine (npm run server / Electron main).
      '/api': {
        target: harnessTarget,
        changeOrigin: true,
        // A dead bridge must yield a JSON error, not an empty body — the UI
        // parses JSON and would otherwise show "Unexpected end of JSON input".
        configure: (proxy) => {
          proxy.on('error', (_error, _req, res) => {
            if (res instanceof ServerResponse && !res.headersSent) {
              res.writeHead(502, { 'Content-Type': 'application/json' });
            }
            res.end(JSON.stringify({ error: 'Local harness engine is offline. Start it with: npm run server' }));
          });
        },
      },
      '/health': {
        target: harnessTarget,
        changeOrigin: true,
      },
      // Embedded Flutter web preview compiler + static build output.
      '/preview': {
        target: harnessTarget,
        changeOrigin: true,
      },
      // One-click publish web host.
      '/publish': {
        target: harnessTarget,
        changeOrigin: true,
      },
    },
  },
  };
});
