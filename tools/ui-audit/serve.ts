/**
 * pnpm exec tsx tools/ui-audit/serve.ts <state-dir>
 *
 * Starts the real app with the manual's made-up school for a UI audit: a fresh `ui_audit` schema
 * of the TEST database (never the dev one), the API on 4327 and a production web build on 5327.
 * Stays up until stopped; `crawl.ts` reads <state-dir>/demo.json.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedDemoSchool } from '../manual/demo-school.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const state = resolve(process.argv[2] ?? 'ui-audit-state');
const files = join(state, 'files');
mkdirSync(files, { recursive: true });

const env: Record<string, string> = {};
for (const line of readFileSync(join(root, '.env'), 'utf8').split('\n')) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]!] = m[2]!.replace(/^['"]|['"]$/g, '');
}
for (const [k, v] of Object.entries(env)) process.env[k] ??= v;
const base = process.env.TEST_DATABASE_URL;
if (!base || base === process.env.DATABASE_URL)
  throw new Error('TEST_DATABASE_URL is needed and must differ from DATABASE_URL.');
const url = new URL(base);
url.searchParams.set('schema', 'ui_audit');
const db = url.toString();
const prisma = (args: string[], to: string, input?: string) =>
  execFileSync('pnpm', ['exec', 'prisma', ...args], {
    cwd: root,
    input,
    env: { ...process.env, DATABASE_URL: to },
    stdio: ['pipe', 'ignore', 'inherit'],
  });

prisma(['db', 'execute', '--stdin'], base, 'DROP SCHEMA IF EXISTS "ui_audit" CASCADE;');
prisma(['migrate', 'deploy'], db);
const seeded = await seedDemoSchool(db, files);
writeFileSync(join(state, 'demo.json'), JSON.stringify(seeded));
console.log('seeded');

const run = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: db,
  API_PORT: '4327',
  CORS_ORIGINS: 'http://localhost:5327',
  FILES_DIR: files,
  SMS_DRIVER: 'console',
  EMAIL_DRIVER: 'console',
  DEFAULT_SCHOOL: 'default',
  LOG_LEVEL: 'warn',
  AUTH_RATE_LIMIT_PER_MIN: '10000',
  API_RATE_LIMIT_PER_MIN: '100000',
  VITE_API_PROXY: 'http://127.0.0.1:4327',
  VITE_API_URL: '',
};
const web = join(root, 'apps/web');
const vite = join(web, 'node_modules/.bin/vite');
const out = join(state, 'web');
execFileSync(vite, ['build', '--outDir', out, '--emptyOutDir'], {
  cwd: web,
  env: { ...run, NODE_ENV: 'production' },
});
const kids = [
  spawn(join(root, 'node_modules/.bin/tsx'), ['src/main.ts'], {
    cwd: join(root, 'apps/api'),
    env: run,
    stdio: 'inherit',
  }),
  spawn(vite, ['preview', '--outDir', out, '--port', '5327', '--strictPort'], {
    cwd: web,
    env: run,
    stdio: 'inherit',
  }),
];
for (const s of ['SIGINT', 'SIGTERM'] as const)
  process.on(s, () => {
    for (const k of kids) k.kill();
    process.exit(0);
  });
console.log('ready http://localhost:5327');
