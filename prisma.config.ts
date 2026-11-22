import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Prisma 7: datasource URL and seed live here; schema is multi-file (ADR-004).
export default defineConfig({
  schema: 'prisma/schema',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed/index.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://usms:change-me@localhost:5432/eakpusta_usms',
  },
});
