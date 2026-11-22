import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../app.js';
import { loadConfig } from '../platform/config/index.js';
import { createPrisma } from '../platform/db/index.js';

// Emits apps/api/openapi.json without touching the database (API.md §6).
const config = loadConfig({
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://openapi@localhost/none',
  JWT_SECRET: process.env.JWT_SECRET ?? 'x'.repeat(32),
});
const { app } = await buildApp({ config, db: createPrisma(config.DATABASE_URL) });
await app.ready();
const out = fileURLToPath(new URL('../../openapi.json', import.meta.url));
await writeFile(out, `${JSON.stringify(app.swagger(), null, 2)}\n`);
await app.close();
console.warn(`Wrote ${out}`);
