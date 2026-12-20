/**
 * pnpm exec tsx tools/ui-audit/serve.ts <state-dir>
 *
 * Starts the real app with the manual's made-up school for a UI audit: a fresh `ui_audit` schema
 * of the TEST database (never the dev one), the API on 4327 and a production web build on 5327.
 * Stays up until stopped; `crawl.ts` reads <state-dir>/demo.json.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedDemoSchool } from '../manual/demo-school.js';

// Two runs side by side need their own: UI_AUDIT_RUN=2 gives ports 4337 / 5337 and schema ui_audit_2.
const n = Number(process.env.UI_AUDIT_RUN ?? 1);
const API = String(4317 + n * 10);
const WEB = String(5317 + n * 10);
const SCHEMA = n === 1 ? 'ui_audit' : `ui_audit_${n}`;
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
url.searchParams.set('schema', SCHEMA);
const db = url.toString();
const prisma = (args: string[], to: string, input?: string) =>
  execFileSync('pnpm', ['exec', 'prisma', ...args], {
    cwd: root,
    input,
    env: { ...process.env, DATABASE_URL: to },
    stdio: ['pipe', 'ignore', 'inherit'],
  });

// Never take the data away from a run that is still up.
for (const port of [API, WEB])
  await new Promise<void>((ok, no) => {
    const probe = createServer()
      .once('error', () => no(new Error(`Port ${port} is in use. Set UI_AUDIT_RUN to 2 or more.`)))
      .listen(Number(port), () => probe.close(() => ok()));
  });

prisma(['db', 'execute', '--stdin'], base, `DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE;`);
prisma(['migrate', 'deploy'], db);
const seeded = await seedDemoSchool(db, files);
writeFileSync(join(state, 'demo.json'), JSON.stringify(seeded));
console.log('seeded');

const run = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: db,
  API_PORT: API,
  CORS_ORIGINS: `http://localhost:${WEB}`,
  FILES_DIR: files,
  SMS_DRIVER: 'console',
  EMAIL_DRIVER: 'console',
  DEFAULT_SCHOOL: 'default',
  LOG_LEVEL: 'warn',
  AUTH_RATE_LIMIT_PER_MIN: '10000',
  API_RATE_LIMIT_PER_MIN: '100000',
  VITE_API_PROXY: `http://127.0.0.1:${API}`,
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
  spawn(vite, ['preview', '--outDir', out, '--port', WEB, '--strictPort'], {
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
console.log(`ready http://localhost:${WEB}`);
