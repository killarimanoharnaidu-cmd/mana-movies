import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The Express server serves the built client from /dist and exposes the JSON API
// under /api. During local development Vite proxies API calls to the Node server.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/media': 'http://127.0.0.1:3000'
    }
  }
});
