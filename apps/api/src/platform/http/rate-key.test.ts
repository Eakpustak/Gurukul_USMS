import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { CLOSED_KEY, rateLimitKey } from './rate-key.js';

const req = (ip: string | undefined) => ({ ip }) as unknown as FastifyRequest;

describe('rate-limit key (UX-025)', () => {
  it('keys by address, IPv6 by its /64 and mapped IPv4 as IPv4', () => {
    expect(rateLimitKey(req('203.0.113.7'))).toBe('203.0.113.7');
    expect(rateLimitKey(req('2001:db8:1:2:aaaa::1'))).toBe(rateLimitKey(req('2001:db8:1:2::9')));
    expect(rateLimitKey(req('::ffff:203.0.113.7'))).toBe('203.0.113.7');
  });

  it('a connection that closed mid-request has no address: one shared bucket, no error', () => {
    expect(() => rateLimitKey(req(undefined))).not.toThrow();
    expect(rateLimitKey(req(undefined))).toBe(CLOSED_KEY);
  });
});
