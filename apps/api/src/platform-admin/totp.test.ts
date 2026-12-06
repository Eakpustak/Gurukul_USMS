import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, totpCode, verifyTotp } from './totp.js';

/** RFC 6238 appendix B test vectors (SHA-1, secret "12345678901234567890"). */
const SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP', () => {
  it('matches the RFC 6238 vectors (last 6 digits)', () => {
    expect(totpCode(SECRET, Math.floor(59 / 30))).toBe('287082');
    expect(totpCode(SECRET, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpCode(SECRET, Math.floor(1234567890 / 30))).toBe('005924');
    expect(totpCode(SECRET, Math.floor(2000000000 / 30))).toBe('279037');
  });

  it('base32 round-trips', () => {
    const b = Buffer.from('any bytes ÿ');
    expect(base32Decode(base32Encode(b))).toEqual(b);
  });

  it('accepts one step of drift, refuses reuse and junk', () => {
    const now = 1_234_567_890_000;
    const step = Math.floor(now / 30_000);
    expect(verifyTotp(SECRET, totpCode(SECRET, step), null, now)).toBe(step);
    expect(verifyTotp(SECRET, totpCode(SECRET, step - 1), null, now)).toBe(step - 1);
    expect(verifyTotp(SECRET, totpCode(SECRET, step - 2), null, now)).toBeNull();
    expect(verifyTotp(SECRET, totpCode(SECRET, step), step, now)).toBeNull();
    expect(verifyTotp(SECRET, '12345', null, now)).toBeNull();
  });
});
