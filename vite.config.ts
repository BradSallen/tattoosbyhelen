import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { prerender } from './build/prerender';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [react(), cloudflare({ viteEnvironment: { name: 'worker' } }), prerender()],
  environments: {
    worker: {
      build: { sourcemap: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
