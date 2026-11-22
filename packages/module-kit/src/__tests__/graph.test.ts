import { describe, expect, it } from 'vitest';
import { blockingDependents, GraphError, planEnable, validateGraph } from '../graph.js';

const nodes = [
  { key: 'academics' },
  { key: 'students', dependsOn: ['academics'] },
  { key: 'fees', dependsOn: ['students', 'academics'] },
  { key: 'library', dependsOn: ['students'] },
];

describe('validateGraph', () => {
  it('orders dependencies first', () => {
    const order = validateGraph(nodes);
    expect(order.indexOf('academics')).toBeLessThan(order.indexOf('students'));
    expect(order.indexOf('students')).toBeLessThan(order.indexOf('fees'));
  });

  it('rejects unknown dependencies', () => {
    expect(() => validateGraph([{ key: 'a', dependsOn: ['ghost'] }])).toThrow(
      /unknown module "ghost"/,
    );
  });

  it('rejects cycles and names the path', () => {
    expect(() =>
      validateGraph([
        { key: 'a', dependsOn: ['b'] },
        { key: 'b', dependsOn: ['c'] },
        { key: 'c', dependsOn: ['a'] },
      ]),
    ).toThrow(/cycle: a → b → c → a/);
  });

  it('rejects duplicate keys', () => {
    expect(() => validateGraph([{ key: 'a' }, { key: 'a' }])).toThrow(GraphError);
  });
});

describe('planEnable', () => {
  it('returns transitive dependencies that are off, deps first', () => {
    expect(planEnable(nodes, new Set(), 'fees')).toEqual(['academics', 'students']);
  });
  it('skips dependencies already on', () => {
    expect(planEnable(nodes, new Set(['academics']), 'fees')).toEqual(['students']);
  });
  it('throws for unknown module', () => {
    expect(() => planEnable(nodes, new Set(), 'nope')).toThrow(GraphError);
  });
});

describe('blockingDependents', () => {
  it('lists enabled transitive dependents', () => {
    const on = new Set(['academics', 'students', 'fees', 'library']);
    expect(blockingDependents(nodes, on, 'academics')).toEqual(['fees', 'library', 'students']);
  });
  it('ignores dependents that are off', () => {
    expect(blockingDependents(nodes, new Set(['academics', 'students']), 'students')).toEqual([]);
  });
});
