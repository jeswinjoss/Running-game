import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative asset paths so it works on GitHub Pages subpaths (/Running-game/)
  build: { target: 'es2020', chunkSizeWarningLimit: 700 },
});
