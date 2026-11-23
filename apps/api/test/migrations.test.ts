import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Prisma can't express some indexes (partial, NULLS NOT DISTINCT, expression), so they live as
 * hand-written SQL. `prisma migrate dev` then sees them as drift and generates `DROP INDEX` for
 * them in the NEXT migration. This guard fails CI if any migration drops an index that an
 * earlier migration created by hand. Fix: delete the DROP lines from the generated SQL.
 * A migration that drops an index and re-creates it under the same name (a deliberate
 * redefinition, e.g. making it per school) is allowed.
 */
const dir = fileURLToPath(new URL('../../../prisma/migrations', import.meta.url));
const migrations = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort()
  .map((name) => ({ name, sql: readFileSync(`${dir}/${name}/migration.sql`, 'utf8') }));

const HAND_WRITTEN = /CREATE UNIQUE INDEX "([^"]+)"[^;]*(NULLS NOT DISTINCT|WHERE|lower\()/g;

describe('migrations', () => {
  it('never drop hand-written indexes that Prisma cannot model', () => {
    const created = new Map<string, string>();
    const problems: string[] = [];
    for (const m of migrations) {
      for (const [name, at] of created) {
        const recreated = new RegExp(`CREATE UNIQUE INDEX "${name}"`).test(m.sql);
        if (m.sql.includes(`DROP INDEX "${name}"`) && !recreated) {
          problems.push(`${m.name} drops "${name}" (created by hand in ${at})`);
        }
      }
      for (const match of m.sql.matchAll(HAND_WRITTEN)) created.set(match[1]!, m.name);
    }
    expect(created.size).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});
