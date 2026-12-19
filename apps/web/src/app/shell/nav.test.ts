import { describe, expect, it } from 'vitest';
import type { Bootstrap } from '@usms/shared';
import { adminNav, moduleNav } from './nav';
import { defineClientModule } from '../module-kit';

const boot = (enabled: boolean, permissions: string[]): Bootstrap => ({
  user: {
    id: '1',
    name: 'A',
    email: null,
    roles: [],
    theme: 'dark',
    locale: 'en',
    mustChangePassword: false,
    twoStep: { enabled: false, required: false, dueAt: null },
  },
  modules: [
    {
      key: 'demo',
      name: 'Demo',
      group: 'engagement',
      icon: 'lamp',
      version: '0.1.0',
      enabled,
      readOnly: false,
    },
  ],
  flags: {},
  permissions,
  billing: null,
  settings: {
    school: { name: 'S', code: 's' },
    parentLanguages: [],
    colours: null,
    lightShade: 'soft',
    academicYear: null,
  },
});
const demo = defineClientModule({
  key: 'demo',
  nav: [{ label: 'Demo', icon: 'lamp', to: '/demo', permission: 'demo:thought:read' }],
});

describe('nav', () => {
  it('shows a module nav item only when the module is on and the user may see it', () => {
    expect(moduleNav([demo], boot(true, ['demo:thought:read']))).toHaveLength(1);
    expect(moduleNav([demo], boot(false, ['demo:thought:read']))).toHaveLength(0);
    expect(moduleNav([demo], boot(true, []))).toHaveLength(0);
  });
  it('scoped permissions still count', () => {
    expect(moduleNav([demo], boot(true, ['demo:thought:read:own-class']))).toHaveLength(1);
  });
  it('admin nav is permission-gated', () => {
    expect(adminNav(boot(true, ['system:module:read'])).map((n) => n.label)).toEqual(['Modules']);
  });
});
