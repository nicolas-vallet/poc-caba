import { defineConfig } from 'vite';

// Relative base: the build also works from a sub-folder (GitHub Pages, etc.).
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 900 },
});
