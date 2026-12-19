import { describe, expect, it } from 'vitest';
import { loadConfig } from './config/index.js';
import { createSecrets } from './secrets.js';

const base = {
  DATABASE_URL: 'postgres://x',
  JWT_SECRET: 'a-very-long-test-secret-of-at-least-32-chars',
};

describe('secrets at rest (ADR-023)', () => {
  it('seals and opens; another school or a tampered value does not open', () => {
    const s = createSecrets(loadConfig({ ...base, NODE_ENV: 'test' }));
    const sealed = s.seal('rzp-secret-123', 'school-a');
    expect(sealed).not.toContain('rzp-secret-123');
    expect(s.open(sealed, 'school-a')).toBe('rzp-secret-123');
    expect(() => s.open(sealed, 'school-b')).toThrow();
    const parts = sealed.split('.');
    parts[3] = Buffer.from('other').toString('base64url');
    expect(() => s.open(parts.join('.'), 'school-a')).toThrow();
    expect(s.seal('x', 'a')).not.toBe(s.seal('x', 'a'));
  });

  it('production needs SECRETS_KEY to seal anything', () => {
    const prod = { ...base, NODE_ENV: 'production', JWT_SECRET: 'p'.repeat(40) };
    expect(createSecrets(loadConfig(prod)).available).toBe(false);
    const s = createSecrets(loadConfig({ ...prod, SECRETS_KEY: 'k'.repeat(32) }));
    expect(s.open(s.seal('ok', 'x'), 'x')).toBe('ok');
  });

  it('refuses a sealed value whose check tag was cut short', () => {
    const secrets = createSecrets(loadConfig({ ...base, NODE_ENV: 'test' }));
    const [v, iv, tag, body] = secrets.seal('hello', 'school').split('.');
    const short = Buffer.from(tag!, 'base64url').subarray(0, 4).toString('base64url');
    expect(() => secrets.open([v, iv, short, body].join('.'), 'school')).toThrow();
  });
});
