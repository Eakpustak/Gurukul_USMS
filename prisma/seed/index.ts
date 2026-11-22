// Prisma seed entry (prisma.config.ts). Per-module seeders live with their module; this runs them.
import { seed } from '../../apps/api/src/scripts/seed.js';

await seed();
