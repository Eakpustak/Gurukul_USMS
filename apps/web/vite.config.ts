import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const api = process.env.VITE_API_PROXY ?? 'http://localhost:4000';

// Same-origin in dev (proxy) and prod (nginx) → refresh cookie stays first-party, no CORS.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: { '/api': { target: api, changeOrigin: false }, '/ready': api, '/health': api },
  },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 600 },
  test: {
    // themes.test.ts reads the design tokens; vitest leaves stylesheets empty otherwise.
    css: { include: [/tokens\.css/] },
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
