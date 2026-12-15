import { defineConfig } from 'vite';

// base: './' keeps the build portable: it works at a domain root, at a GitHub
// Pages project path (/WebGame2/), and from the local preview server.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: {
          phaser: ['phaser'],
        },
      },
    },
  },
});
