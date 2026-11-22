import { defineConfig } from 'tsup';

// Bundle workspace packages (TS source) into the server; keep npm deps external.
export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/^@usms\//],
});
