/**
 * Pure dependency-graph logic for module toggles (MODULES.md §1 rule 3).
 * No I/O — the registry feeds it manifests + current state.
 */
export interface GraphNode {
  key: string;
  locked?: boolean;
  dependsOn?: string[];
}

export class GraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GraphError';
  }
}

/** Throws on unknown dependency or cycle. Returns keys in dependency order (deps first). */
export function validateGraph(nodes: readonly GraphNode[]): string[] {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  if (byKey.size !== nodes.length) {
    const seen = new Set<string>();
    for (const n of nodes) {
      if (seen.has(n.key)) throw new GraphError(`Duplicate module key "${n.key}"`);
      seen.add(n.key);
    }
  }
  for (const n of nodes) {
    for (const d of n.dependsOn ?? []) {
      if (!byKey.has(d)) throw new GraphError(`"${n.key}" depends on unknown module "${d}"`);
    }
  }
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (key: string, path: string[]) => {
    const s = state.get(key);
    if (s === 'done') return;
    if (s === 'visiting') throw new GraphError(`Dependency cycle: ${[...path, key].join(' → ')}`);
    state.set(key, 'visiting');
    for (const d of byKey.get(key)?.dependsOn ?? []) visit(d, [...path, key]);
    state.set(key, 'done');
    order.push(key);
  };
  for (const n of nodes) visit(n.key, []);
  return order;
}

/** Modules (transitively) required by `key` that are currently off — they get enabled too. */
export function planEnable(
  nodes: readonly GraphNode[],
  enabled: ReadonlySet<string>,
  key: string,
): string[] {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  if (!byKey.has(key)) throw new GraphError(`Unknown module "${key}"`);
  const toEnable: string[] = [];
  const seen = new Set<string>();
  const walk = (k: string) => {
    for (const d of byKey.get(k)?.dependsOn ?? []) {
      if (seen.has(d)) continue;
      seen.add(d);
      walk(d);
      if (!enabled.has(d)) toEnable.push(d);
    }
  };
  walk(key);
  return toEnable;
}

/** Enabled modules that directly or transitively depend on `key` — these block disabling it. */
export function blockingDependents(
  nodes: readonly GraphNode[],
  enabled: ReadonlySet<string>,
  key: string,
): string[] {
  const blockers = new Set<string>();
  const walk = (target: string) => {
    for (const n of nodes) {
      if ((n.dependsOn ?? []).includes(target) && enabled.has(n.key) && !blockers.has(n.key)) {
        blockers.add(n.key);
        walk(n.key);
      }
    }
  };
  walk(key);
  return [...blockers].sort();
}
