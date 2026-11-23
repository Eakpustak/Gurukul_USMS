/**
 * pnpm gen:module <key> [--group <group>] [--depends a,b] [--name "Display name"]
 *
 * Scaffolds a module (MODULES.md §7): API folder with manifest + public index + a probe route,
 * a toggle-contract-ready manifest, web client module with a lazy page, a Prisma schema stub,
 * and the docs/modules/<key>.md PRD stub. Registers it in both _registry.gen.ts files.
 * New modules start OFF (defaultEnabled: false) — unfinished work ships dark.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODULE_GROUPS } from '../packages/shared/src/schemas/modules.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const key = args.find((a) => !a.startsWith('--'));
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const fail = (msg: string): never => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};

if (!key || !/^[a-z][a-z0-9-]*$/.test(key))
  fail('Usage: pnpm gen:module <kebab-key> [--group tools] [--depends a,b] [--name "Name"]');
const k = key!;
const group = opt('group') ?? 'tools';
if (!(MODULE_GROUPS as readonly string[]).includes(group))
  fail(`--group must be one of ${MODULE_GROUPS.join(', ')}`);
const depends = (opt('depends') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const name =
  opt('name') ??
  k
    .split('-')
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ');
const camel = k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const Pascal = camel[0]!.toUpperCase() + camel.slice(1);

const apiDir = join(root, 'apps/api/src/modules', k);
const webDir = join(root, 'apps/web/src/modules', k);
if (existsSync(apiDir) || existsSync(webDir)) fail(`Module "${k}" already exists`);

const write = (path: string, content: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  console.log(`  + ${path.slice(root.length + 1)}`);
};

const deps = depends.length ? `\n  dependsOn: [${depends.map((d) => `'${d}'`).join(', ')}],` : '';

// ---------- API ----------
write(
  join(apiDir, 'module.manifest.ts'),
  `import { defineModule } from '@usms/module-kit';
import type { PlatformContext } from '../../platform/context.js';
import { ${camel}Routes } from './routes/${k}.routes.js';

export default defineModule<PlatformContext>({
  key: '${k}',
  name: '${name}',
  description: 'TODO: one sentence on what this module does for the school.',
  version: '0.1.0',
  group: '${group}',
  icon: 'box',
  defaultEnabled: false,${deps}
  pages: 1,
  permissions: [{ key: '${k}:item:read', description: 'View ${name.toLowerCase()}' }],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/${k}/ping' } },
  routes: ${camel}Routes,
});
`,
);
write(
  join(apiDir, 'index.ts'),
  `// Public API of ${k} — the ONLY file other modules may import (MODULES.md §5).\nexport {};\n`,
);
write(
  join(apiDir, 'routes', `${k}.routes.ts`),
  `import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PlatformContext } from '../../../platform/context.js';
import { ${camel}Service } from '../services/${k}.service.js';

export async function ${camel}Routes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = ${camel}Service(ctx);

  r.get(
    '/ping',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission('${k}:item:read')],
      schema: { tags: ['${k}'], response: { 200: z.object({ ok: z.literal(true), module: z.string() }) } },
    },
    async () => svc.ping(),
  );
}
`,
);
write(
  join(apiDir, 'services', `${k}.service.ts`),
  `import type { PlatformContext } from '../../../platform/context.js';

// Business rules live here. Prisma calls go in ../repo/ only.
export function ${camel}Service(_ctx: PlatformContext) {
  return {
    ping: () => ({ ok: true as const, module: '${k}' }),
  };
}
`,
);
write(
  join(apiDir, 'repo', `${k}.repo.ts`),
  `// Prisma queries for this module's own tables (prefix them, e.g. \`${k.slice(0, 3)}_*\`).\nexport const ${camel}Repo = {};\n`,
);
write(
  join(apiDir, 'README.md'),
  `# ${name} (\`${k}\`)\n\nSee [docs/modules/${k}.md](../../../../../docs/modules/${k}.md). The toggle contract test covers this module automatically.\n`,
);

// ---------- Web ----------
write(
  join(webDir, 'module.client.ts'),
  `import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: '${k}',
  nav: [{ label: '${name}', icon: 'box', to: '/${k}', permission: '${k}:item:read' }],
  routes: [{ path: '/${k}', title: '${name}', permission: '${k}:item:read', component: () => import('./routes/${Pascal}Page') }],
  widgets: {},
  commands: [],
});
`,
);
write(
  join(webDir, 'routes', `${Pascal}Page.tsx`),
  `import { Box } from 'lucide-react';
import { EmptyState } from '@usms/ui';

export default function ${Pascal}Page() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-[28px] font-semibold">${name}</h1>
      </header>
      <EmptyState icon={<Box />} title="Nothing here yet">This module is being built.</EmptyState>
    </div>
  );
}
`,
);

// ---------- Prisma + docs ----------
write(
  join(root, 'prisma/schema', `${k}.prisma`),
  `// ${k} — tables owned by this module. Prefix: ${k.slice(0, 3)}_*
// FKs only to shared-kernel tables (MODULES.md §5). Run \`pnpm db:migrate:dev\` after adding models.
//
// Every table belongs to a school (ADR-020). Add to each model:
//   schoolId String @default(dbgenerated("app_school_id()")) @map("school_id") @db.Uuid
//   school   School @relation(fields: [schoolId], references: [id], onDelete: Restrict)
// (+ the back-relation on School), make unique keys per school (@@unique([schoolId, …])), and
// append to the migration:
//   ALTER TABLE "<t>" ENABLE ROW LEVEL SECURITY;
//   CREATE POLICY "school_isolation" ON "<t>" USING ("school_id" = app_school_id())
//     WITH CHECK ("school_id" = app_school_id());
// test/tenancy.test.ts fails for any table without them.
`,
);
const tpl = readFileSync(join(root, 'docs/modules/_TEMPLATE.md'), 'utf8')
  .replace('`<key>` — <Name>', `\`${k}\` — ${name}`)
  .replace('Draft | In progress | Beta | Stable', 'Draft')
  .replace('<core|lifecycle|academics|money|people|comms|campus|engagement|insight|tools>', group)
  .replace('`a`, `b`', depends.map((d) => `\`${d}\``).join(', ') || '—');
write(join(root, 'docs/modules', `${k}.md`), tpl);

// ---------- Register ----------
const register = (file: string, line: string, imp: string) => {
  const p = join(root, file);
  let s = readFileSync(p, 'utf8');
  const lastImport = s.lastIndexOf('\nimport ');
  const eol = s.indexOf('\n', lastImport + 1);
  s = `${s.slice(0, eol + 1)}${imp}\n${s.slice(eol + 1)}`;
  s = s.replace('  // @gen:module-insert', `  ${line},\n  // @gen:module-insert`);
  writeFileSync(p, s);
  console.log(`  ~ ${file}`);
};
register(
  'apps/api/src/modules/_registry.gen.ts',
  camel,
  `import ${camel} from './${k}/module.manifest.js';`,
);
register(
  'apps/web/src/modules/_registry.gen.ts',
  camel,
  `import ${camel} from './${k}/module.client';`,
);

console.log(`\n✓ ${k} scaffolded (off by default). Next:
  1. Fill in docs/modules/${k}.md (required before code)
  2. Add models to prisma/schema/${k}.prisma → pnpm db:migrate:dev
  3. pnpm openapi && pnpm gen:client
  4. pnpm check   (toggle contract + boundaries run automatically)`);
