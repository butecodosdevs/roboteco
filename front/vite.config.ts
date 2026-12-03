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
    // `../web` only once the old single-file panel is gone; until then a build
    // here must not touch what the cluster serves.
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});
