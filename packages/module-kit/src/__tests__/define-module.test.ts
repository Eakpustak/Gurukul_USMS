import { describe, expect, it } from 'vitest';
import { defineModule, ManifestError } from '../define-module.js';

const base = {
  key: 'demo',
  name: 'Demo',
  description: 'd',
  version: '0.1.0',
  group: 'tools' as const,
  icon: 'box',
  contract: { probe: { method: 'GET' as const, url: '/api/v1/demo/ping' } },
};

describe('defineModule', () => {
  it('accepts a valid manifest', () => {
    expect(defineModule(base).key).toBe('demo');
  });
  it('rejects bad permission keys', () => {
    expect(() =>
      defineModule({ ...base, permissions: [{ key: 'demo.read', description: '' }] }),
    ).toThrow(ManifestError);
  });
  it('requires flags to be prefixed with the module key', () => {
    expect(() =>
      defineModule({ ...base, flags: [{ key: 'other.thing', default: false, description: '' }] }),
    ).toThrow(/must be prefixed/);
  });
  it('requires a toggle contract for non-locked modules', () => {
    const { contract: _c, ...noContract } = base;
    expect(() => defineModule(noContract)).toThrow(/toggle contract/);
  });
  it('only core.* may be locked', () => {
    expect(() => defineModule({ ...base, locked: true })).toThrow(/locked/);
    expect(defineModule({ ...base, key: 'core.x', locked: true }).locked).toBe(true);
  });
});
