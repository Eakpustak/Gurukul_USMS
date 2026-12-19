import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const api = process.env.VITE_API_PROXY ?? 'http://localhost:4000';

/**
 * The phone app (ADR-030, `pnpm build:app`). It has no web server to send headers, so the rules
 * apps/web/security-headers.conf sets for the website are in the page, with the API's address.
 */
const isApp = process.env.VITE_APP === 'android';
const pay = 'https://*.cashfree.com https://*.phonepe.com';
const appPolicy = (address: string) =>
  [
    "default-src 'self'",
    "script-src 'self' https://checkout.razorpay.com https://sdk.cashfree.com https://mercury.phonepe.com",
    "style-src 'self' 'unsafe-inline'",
    `frame-src https://api.razorpay.com https://checkout.razorpay.com ${pay}`,
    `img-src 'self' data: blob: ${address}`,
    "font-src 'self'",
    `connect-src 'self' ${address} https://api.razorpay.com https://lumberjack.razorpay.com ${pay}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
const appPage: Plugin = {
  name: 'gurukul-app-page',
  transformIndexHtml() {
    const address = process.env.VITE_API_URL ?? '';
    if (!/^https:\/\/[a-z0-9.-]+$/.test(address))
      throw new Error('The app needs VITE_API_URL=https://… without a path');
    return [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: appPolicy(address) },
        injectTo: 'head-prepend',
      },
    ];
  },
};

// Same-origin in dev (proxy) and prod (nginx) → refresh cookie stays first-party, no CORS.
export default defineConfig({
  plugins: [react(), tailwindcss(), isApp && appPage],
  // Stated also when it's off, so the website's build leaves the app's code out.
  define: { 'import.meta.env.VITE_APP': JSON.stringify(process.env.VITE_APP ?? '') },
  server: {
    port: 5173,
    proxy: { '/api': { target: api, changeOrigin: false }, '/ready': api, '/health': api },
  },
  build: { target: 'es2022', sourcemap: !isApp, chunkSizeWarningLimit: 600 },
  test: {
    // themes.test.ts reads the design tokens; vitest leaves stylesheets empty otherwise.
    css: { include: [/tokens\.css/] },
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
