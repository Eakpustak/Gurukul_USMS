/**
 * Module boundary check (MODULES.md §5, CONTRIBUTING §3). Fails CI when:
 *  1. a module imports another module's internals (anything but its index.ts),
 *  2. a module imports a module that isn't in its manifest `dependsOn` or `optionalWith`
 *     (an `optionalWith` module's API may be called only while `ctx.registry.isEnabled` says so),
 *  3. Prisma model calls appear outside a module's `repo/` folder,
 *  4. a web module imports another web module's folder.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiModules = join(root, 'apps/api/src/modules');
const webModules = join(root, 'apps/web/src/modules');

const walk = (dir: string): string[] => {
  try {
    return readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
    });
  } catch {
    return [];
  }
};
const folders = (dir: string) => {
  try {
    return readdirSync(dir).filter((f) => statSync(join(dir, f)).isDirectory());
  } catch {
    return [];
  }
};

const IMPORT_RE =
  /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
const PRISMA_RE =
  /\b(?:db|tx|prisma)\.[a-z][A-Za-z]*\.(?:findMany|findUnique|findUniqueOrThrow|findFirst|findFirstOrThrow|create|createMany|update|updateMany|upsert|delete|deleteMany|count|aggregate|groupBy)\(/;

interface ModInfo {
  key: string;
  deps: string[];
}
const info = new Map<string, ModInfo>();
for (const folder of folders(apiModules)) {
  const file = join(apiModules, folder, 'module.manifest.ts');
  let src: string;
  try {
    src = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  const key = /key:\s*'([^']+)'/.exec(src)?.[1] ?? folder;
  const list = (field: string) =>
    [
      ...(new RegExp(`${field}:\\s*\\[([^\\]]*)\\]`).exec(src)?.[1] ?? '').matchAll(/'([^']+)'/g),
    ].map((m) => m[1]!);
  info.set(folder, { key, deps: [...list('dependsOn'), ...list('optionalWith')] });
}

const problems: string[] = [];
const rel = (p: string) => relative(root, p);

for (const folder of info.keys()) {
  const me = info.get(folder)!;
  for (const file of walk(join(apiModules, folder))) {
    const src = readFileSync(file, 'utf8');
    const inRepo = file.includes(`${sep}repo${sep}`);
    const isTest = /\.test\.ts$/.test(file) || file.includes(`${sep}__tests__${sep}`);
    if (!inRepo && !isTest) {
      src.split('\n').forEach((line, i) => {
        if (PRISMA_RE.test(line))
          problems.push(
            `${rel(file)}:${i + 1} Prisma call outside repo/ → move it into ${folder}/repo/`,
          );
      });
    }
    for (const m of src.matchAll(IMPORT_RE)) {
      const spec = m[1] ?? m[2]!;
      if (!spec.startsWith('.')) continue;
      const target = resolve(dirname(file), spec);
      if (!target.startsWith(apiModules + sep)) continue;
      const [other, ...rest] = relative(apiModules, target).split(sep);
      if (!other || other === folder || !info.has(other)) continue;
      const otherKey = info.get(other)!.key;
      if (rest.join('/').replace(/\.(js|ts)$/, '') !== 'index') {
        problems.push(
          `${rel(file)} deep-imports ${other}/${rest.join('/')} → import ${other}/index.js instead`,
        );
      }
      if (!me.deps.includes(otherKey)) {
        problems.push(
          `${rel(file)} imports "${otherKey}" but ${me.key} doesn't list it in dependsOn or optionalWith`,
        );
      }
    }
  }
}

for (const folder of folders(webModules)) {
  for (const file of walk(join(webModules, folder))) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(IMPORT_RE)) {
      const spec = m[1] ?? m[2]!;
      if (!spec.startsWith('.')) continue;
      const target = resolve(dirname(file), spec);
      if (!target.startsWith(webModules + sep)) continue;
      const other = relative(webModules, target).split(sep)[0];
      if (other && other !== folder)
        problems.push(
          `${rel(file)} imports web module "${other}" — share via packages/ui or the app shell`,
        );
    }
  }
}

if (problems.length) {
  console.error(`✗ ${problems.length} boundary violation(s):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `✓ boundaries ok (${info.size} api modules, ${folders(webModules).length} web modules)`,
);
