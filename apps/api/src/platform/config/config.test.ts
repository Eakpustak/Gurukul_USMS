import { describe, expect, it } from 'vitest';
import { loadConfig } from './index.js';

const base = { DATABASE_URL: 'postgresql://x@localhost/db', JWT_SECRET: 'a'.repeat(32) };

describe('loadConfig', () => {
  it('fails fast with a readable list of problems', () => {
    expect(() => loadConfig({ JWT_SECRET: 'short' })).toThrow(/DATABASE_URL[\s\S]*JWT_SECRET/);
  });
  it('splits CORS origins and defaults docs on outside production', () => {
    const c = loadConfig({ ...base, CORS_ORIGINS: 'http://a.test, http://b.test' });
    expect(c.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
    expect(c.apiDocs).toBe(true);
  });
  it('refuses the example JWT secret in production', () => {
    expect(() =>
      loadConfig({ ...base, NODE_ENV: 'production', JWT_SECRET: 'change-me'.repeat(5) }),
    ).toThrow(/production/);
  });
  it('sends sign-in codes to the console in dev, nowhere in production', () => {
    expect(loadConfig(base).smsDriver).toBe('console');
    const prod = { ...base, NODE_ENV: 'production', JWT_SECRET: 'p'.repeat(40) };
    expect(loadConfig(prod).smsDriver).toBe('none');
    expect(() => loadConfig({ ...prod, SMS_DRIVER: 'console' })).toThrow(/SMS_DRIVER/);
    expect(loadConfig(prod).emailDriver).toBe('none');
    expect(() => loadConfig({ ...prod, EMAIL_DRIVER: 'memory' })).toThrow(/EMAIL_DRIVER/);
  });
});
