/**
 * Adds a platform operator, or gives an existing one a new temporary password (ADR-025).
 *   pnpm platform:operator <email> "<name>"
 * The temporary password is printed once; it must be changed at first sign-in.
 */
import { loadConfig } from '../platform/config/index.js';
import { createPrisma } from '../platform/db/index.js';
import { upsertOperator } from '../platform-admin/service.js';

const [email, ...nameParts] = process.argv.slice(2);
const name = nameParts.join(' ').trim();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: pnpm platform:operator <email> "<name>"');
  process.exit(1);
}
const config = loadConfig(process.env);
const db = createPrisma(config.DATABASE_URL);
try {
  const r = await upsertOperator(db, email.toLowerCase(), name || email.split('@')[0]!);
  process.stdout.write(
    `${r.created ? `✓ Operator ${r.email} added.` : `✓ ${r.email}: new temporary password.`}\n` +
      `  Temporary password: ${r.temporaryPassword}\n` +
      '  Sign in at /platform and choose your own password.\n',
  );
} finally {
  await db.$disconnect();
}
