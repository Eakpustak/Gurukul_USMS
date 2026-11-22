import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import pg from 'pg';

const root = fileURLToPath(new URL('../../..', import.meta.url));

/**
 * Each run gets a brand-new schema in the test database, migrated with the
 * non-destructive `migrate deploy`. Teardown drops only that schema. Nothing
 * pre-existing is ever reset.
 */
export default async function setup() {
  loadEnv({ path: `${root}/.env`, quiet: true });
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('TEST_DATABASE_URL is required for API tests (see .env.example).');
  if (base === process.env.DATABASE_URL)
    throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL.');

  const schema = `test_${Date.now()}_${randomBytes(3).toString('hex')}`;
  const url = new URL(base);
  url.searchParams.set('schema', schema);
  const schemaUrl = url.toString();

  execSync('pnpm exec prisma migrate deploy', {
    cwd: root,
    env: { ...process.env, DATABASE_URL: schemaUrl, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: 'pipe',
  });
  process.env.TEST_DATABASE_URL = schemaUrl;

  return async () => {
    const client = new pg.Client({ connectionString: base });
    await client.connect();
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  };
}
