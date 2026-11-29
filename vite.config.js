import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative asset paths so it works on GitHub Pages subpaths (/Running-game/)
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      // three.js in its own long-cacheable chunk, so game updates don't re-download the engine
      output: { manualChunks: { three: ['three'] } },
    },
  },
});
