import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    // Fixed filenames, never content hashes: these become ConfigMap keys, and a
    // stable name is what lets the kubelet swap one file in a running pod without
    // a restart. `app-[name].js` covers a chunk if one is ever introduced.
    rollupOptions: {
      output: {
        entryFileNames: 'app.js',
        chunkFileNames: 'app-[name].js',
        assetFileNames: 'app.[ext]',
      },
    },
    // The build writes where the bot reads: `src/core/http.ts` serves `web/` and
    // `kustomization.yaml` turns those files into the `roboteco-web` ConfigMap.
    // Fonts and the logo go inside app.css, so the build stays at three files.
    assetsInlineLimit: 100_000,
    outDir: '../web',
    emptyOutDir: true,
    sourcemap: false,
  },
});
