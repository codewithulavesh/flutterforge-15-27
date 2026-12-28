import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react(), {
    name: 'flutterforge-chat-grammars',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === 'shiki' && importer?.includes('/@streamdown/code/')) {
        return fileURLToPath(new URL('./src/components/ai-elements/chatGrammars.ts', import.meta.url));
      }
    },
  }],
  envPrefix: ['VITE_SUPABASE_', 'VITE_APP_', 'VITE_FLUTTERPAD_URL'],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  optimizeDeps: { exclude: ['lucide-react', '@streamdown/code'] },
  server: {
    port: 5173,
    // The engine keeps its SQLite data in-repo (FF_DATA_DIR=.flutterforge/python),
    // and live e2e scenarios write generated Flutter sources under .tmp; without
    // these ignores every engine write reloads the page.
    watch: { ignored: ['**/.flutterforge/**', '**/.tmp/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.flutterforge/**'] },
  },
});
