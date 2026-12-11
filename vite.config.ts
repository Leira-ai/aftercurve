import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Code splitting: entry carries the shell and pure logic. React is its own
// cacheable chunk. viem + Ammora SDK (chain-sdk) and the covenant builder
// load lazily via dynamic import, after first paint.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/scheduler')) return 'react';
          return undefined;
        },
      },
    },
  },
});
